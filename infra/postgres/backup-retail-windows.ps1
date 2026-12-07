#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [ValidatePattern('^[a-f0-9]{40}$')] [string] $ReleaseSha,
    [Parameter(Mandatory)] [string] $PostgresBin,
    [Parameter(Mandatory)] [string] $SupabaseCa,
    [Parameter(Mandatory)] [string] $ArchiveDirectory,
    [Parameter(Mandatory)] [string] $ScratchDirectory,
    [Parameter(Mandatory)] [ValidatePattern('^age1[0-9a-z]+$')] [string] $AgeRecipient,
    [Parameter(Mandatory)] [string] $AgeIdentityFile,
    [Parameter(Mandatory)] [guid] $DisposableAuthId,
    [ValidatePattern('^[a-z_][a-z0-9_]*\.jqbrttxqchesgomfhtwp$')]
    [string] $BackupUser = 'postgres.jqbrttxqchesgomfhtwp',
    [ValidatePattern('^[1-9][0-9]*[gm]$')] [string] $RestoreMemory = '4g'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$utf8 = [Text.UTF8Encoding]::new($false)
$lf = [string][char]10

function Start-LocalTool($File, [string[]] $Arguments, [hashtable] $Environment = @{}) {
    $info = [Diagnostics.ProcessStartInfo]::new($File)
    $info.UseShellExecute = $false
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardInputEncoding = $utf8
    $info.StandardOutputEncoding = $utf8
    foreach ($arg in $Arguments) { $info.ArgumentList.Add($arg) }
    foreach ($key in @($info.Environment.Keys)) {
        if ($key -like 'PG*' -or $key -in 'DOCKER_HOST', 'DOCKER_CONTEXT') {
            [void] $info.Environment.Remove($key)
        }
    }
    foreach ($key in $Environment.Keys) { $info.Environment[$key] = $Environment[$key] }
    $process = [Diagnostics.Process]::Start($info)
    # Native diagnostics can contain database rows. Drain them without displaying or writing them.
    return @{ Process = $process; Stderr = $process.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null) }
}

function Stop-LocalTool($Task) {
    if ($null -eq $Task) { return }
    $process = $Task.Process
    try {
        if (!$process.HasExited) {
            $process.Kill($true)
            if (!$process.WaitForExit(10000)) { throw 'A local subprocess did not stop.' }
        }
    } finally { $process.Dispose() }
}

function Wait-LocalTask($Task, [int] $Seconds) {
    [void] $Task.WaitAsync([TimeSpan]::FromSeconds($Seconds)).GetAwaiter().GetResult()
}

function Wait-LocalTool($Task, [int] $Seconds) {
    if (!$Task.Process.WaitForExit($Seconds * 1000)) { throw 'A local command timed out.' }
    Wait-LocalTask $Task.Stderr 5
    if ($Task.Process.ExitCode -ne 0) { throw "A local command exited with code $($Task.Process.ExitCode)." }
}

function Invoke-LocalTool {
    param($File, [string[]] $Arguments, [hashtable] $Environment = @{},
          [string] $InputText, [string] $InputFile, [int] $Seconds = 45)
    $task = Start-LocalTool $File $Arguments $Environment
    try {
        $reader = $task.Process.StandardOutput.ReadToEndAsync()
        if ($InputFile) {
            $stream = [IO.File]::OpenRead($InputFile)
            try { Wait-LocalTask ($stream.CopyToAsync($task.Process.StandardInput.BaseStream)) $Seconds }
            finally { $stream.Dispose() }
        } elseif ($PSBoundParameters.ContainsKey('InputText')) {
            Wait-LocalTask ($task.Process.StandardInput.WriteAsync($InputText)) $Seconds
        }
        $task.Process.StandardInput.Close()
        Wait-LocalTool $task $Seconds
        Wait-LocalTask $reader 5
        return $reader.Result.TrimEnd()
    } finally { Stop-LocalTool $task }
}

function Read-Private([string] $Prompt) {
    $secret = Read-Host $Prompt -AsSecureString
    try { return [Net.NetworkCredential]::new('', $secret).Password }
    finally { $secret.Dispose() }
}

function New-PrivateDirectory([string] $Parent) {
    $path = Join-Path $Parent ('tapora-restore-' + [guid]::NewGuid().ToString('N'))
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl.SetOwner($sid)
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
        $sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
    [IO.FileSystemAclExtensions]::Create([IO.DirectoryInfo]::new($path), $acl)
    return $path
}

function Assert-Manifest([string] $Manifest, [string] $ExpectedHistory) {
    $lines = $Manifest -split '\r?\n'
    $history = ($lines | Where-Object { $_ -match '^\d{14}_' }) -join $lf
    if ($history -cne $ExpectedHistory) { throw 'Unexpected pre-retail migration history or checksums.' }
    foreach ($check in 'identities_without_auth_user', 'owned_receipts_without_auth_user',
                       'receipts_with_wrong_line_total', 'receipts_over_refunded') {
        if ($lines -cnotcontains "$check|0") { throw "Backup manifest failed $check." }
    }
    if ($lines -cmatch '^(foreign_key|constraint)\|[^|]+\|false\|') { throw 'Unvalidated constraint.' }
    if ($lines -cnotcontains 'readiness|20261204000000_telegram_auth_notifications') { throw 'Unexpected baseline readiness.' }
}

function Write-EncryptedDump($Snapshot, $Path, $Environment) {
    $encrypt = $dump = $null
    try {
        $encrypt = Start-LocalTool 'age' @('--encrypt', '-r', $AgeRecipient, '-o', $Path)
        $output = $encrypt.Process.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null)
        $dump = Start-LocalTool $pgDump @('-w', "--snapshot=$Snapshot", '--schema=tapora', '--schema=auth', '--format=custom') $Environment
        $dump.Process.StandardInput.Close()
        Wait-LocalTask ($dump.Process.StandardOutput.BaseStream.CopyToAsync($encrypt.Process.StandardInput.BaseStream)) 900
        $encrypt.Process.StandardInput.Close()
        Wait-LocalTool $dump 15
        Wait-LocalTool $encrypt 30
        Wait-LocalTask $output 5
    } finally {
        try { Stop-LocalTool $dump } finally { Stop-LocalTool $encrypt }
    }
}

function Get-SourceAndBackup($Environment, $ExpectedHistory) {
    $snapshot = Start-LocalTool $psql @('-XwqAt', '-v', 'ON_ERROR_STOP=1') $Environment
    try {
        $snapshot.Process.StandardInput.WriteLine(@'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL idle_in_transaction_session_timeout = '22min';
SELECT pg_export_snapshot(), to_char(transaction_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
'@)
        $snapshot.Process.StandardInput.Flush()
        $line = $snapshot.Process.StandardOutput.ReadLineAsync()
        Wait-LocalTask $line 30
        if ($line.Result -cnotmatch '^(?<id>[0-9A-F]+-[0-9A-F]+-[0-9]+)\|(?<utc>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)$') {
            throw 'PostgreSQL did not provide an exported snapshot.'
        }
        $snapshotId = $Matches.id
        $backupUtc = $Matches.utc
        $sql = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET TRANSACTION SNAPSHOT '$snapshotId'; SET LOCAL statement_timeout = '4min';" +
            $lf + $manifestSql + $lf + 'COMMIT;'
        $source = Invoke-LocalTool $psql @('-XwqAt', '-v', 'ON_ERROR_STOP=1') -Environment $Environment -Seconds 300 -InputText $sql
        Assert-Manifest $source $ExpectedHistory
        $name = 'retail-' + $backupUtc.Replace(':', '') + '-' + $ReleaseSha.Substring(0, 12) + '.dump.age'
        $archive = Join-Path $ArchiveDirectory $name
        if ((Test-Path -LiteralPath $archive) -or (Test-Path -LiteralPath "$archive.partial")) {
            throw 'The encrypted archive name already exists.'
        }
        try {
            Write-EncryptedDump $snapshotId "$archive.partial" $Environment
            $snapshot.Process.StandardInput.WriteLine('COMMIT;')
            $snapshot.Process.StandardInput.Close()
            Wait-LocalTool $snapshot 20
            [IO.File]::Move("$archive.partial", $archive)
        } finally {
            if (Test-Path -LiteralPath "$archive.partial") { Remove-Item -LiteralPath "$archive.partial" -Force }
        }
        return @{ Manifest = $source; Time = $backupUtc; Archive = $archive; Name = $name }
    } finally { Stop-LocalTool $snapshot }
}

function Wait-Container([string[]] $Probe, [string] $Label) {
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        try { [void] (Invoke-LocalTool 'docker' $Probe -Seconds 4); return }
        catch { Start-Sleep -Seconds 1 }
    }
    throw "$Label did not become ready."
}

function Verify-Auth($Container, [string] $ExpectedId) {
    $email = Read-Private 'Disposable Auth email'
    $password = Read-Private 'Disposable Auth password'
    try {
        $payload = @{ email = $email; password = $password } | ConvertTo-Json -Compress
        $request = @('exec', '-i', $Container, 'sh', '-ec', @'
umask 077
body=$(mktemp)
trap 'rm -f "$body"' EXIT
cat > "$body"
wget -q -O - --header="Content-Type: application/json" --post-file="$body" "http://127.0.0.1:9999/token?grant_type=password"
'@)
        $response = (Invoke-LocalTool 'docker' $request -InputText $payload) | ConvertFrom-Json
        if ($response.user.id -cne $ExpectedId -or $response.access_token -cnotmatch '^[a-zA-Z0-9_.-]+$') {
            throw 'The isolated password grant did not resolve the intended disposable identity.'
        }
        $request = @('exec', '-i', $Container, 'sh', '-ec',
            'IFS= read -r token; exec wget -q -O - --header="Authorization: Bearer $token" http://127.0.0.1:9999/user')
        $session = (Invoke-LocalTool 'docker' $request -InputText ($response.access_token + $lf)) | ConvertFrom-Json
        if ($session.id -cne $ExpectedId) { throw 'The isolated session resolved a different identity.' }
    } finally { $email = $password = $payload = $response = $session = $null }
}

$stage = 'local tools and inputs'
$scratch = $pgContainer = $authContainer = $backupPassword = $sourceEnv = $authEnv = $localPassword = $null
$attestation = $null
try {
    if (!$IsWindows) { throw 'Run this utility on the approved Windows backup host.' }
    $ArchiveDirectory = (Resolve-Path -LiteralPath $ArchiveDirectory).ProviderPath
    $ScratchDirectory = (Resolve-Path -LiteralPath $ScratchDirectory).ProviderPath
    $AgeIdentityFile = (Resolve-Path -LiteralPath $AgeIdentityFile).ProviderPath
    $SupabaseCa = (Resolve-Path -LiteralPath $SupabaseCa).ProviderPath
    $pgDump = Join-Path $PostgresBin 'pg_dump.exe'
    $pgRestore = Join-Path $PostgresBin 'pg_restore.exe'
    $psql = Join-Path $PostgresBin 'psql.exe'
    foreach ($tool in $pgDump, $pgRestore, $psql) {
        if ((Invoke-LocalTool $tool @('--version')) -notmatch 'PostgreSQL\) 17\.12(\s|$)') { throw 'Use PostgreSQL 17.12 tools.' }
    }
    [void] (Invoke-LocalTool 'age' @('--version'))
    $endpoint = Invoke-LocalTool 'docker' @('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}')
    if ($endpoint -notmatch '^npipe:/{4}\./pipe/docker(?:DesktopLinuxEngine|_engine)$' -or
        (Invoke-LocalTool 'docker' @('info', '--format', '{{.OSType}}')) -cne 'linux') { throw 'Select the local Docker Desktop Linux engine.' }
    foreach ($image in 'postgres:17.12', 'supabase/gotrue:v2.199.0') {
        [void] (Invoke-LocalTool 'docker' @('image', 'inspect', '--format', '{{.Id}}', $image))
    }
    $head = Invoke-LocalTool 'git' @('rev-parse', 'HEAD')
    if ($head -cne $ReleaseSha -or (Invoke-LocalTool 'git' @('status', '--porcelain', '--untracked-files=no'))) {
        throw 'Use the clean, exact pinned candidate checkout.'
    }
    $manifestSql = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'verify-retail-backup.sql')
    $checksums = @(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'retail-migrations.sha256'))
    if ($checksums.Count -ne 6) { throw 'Expected six reviewed migration scripts.' }
    $history = for ($i = 0; $i -lt $checksums.Count; $i++) {
        if ($checksums[$i] -cnotmatch '^(?<hash>[a-f0-9]{64})  (?<path>server/prisma/migrations/(?<name>[0-9a-z_]+)/migration\.sql)$') {
            throw 'Invalid migration checksum manifest.'
        }
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $PSScriptRoot "../../$($Matches.path)")).Hash.ToLowerInvariant() -cne $Matches.hash) {
            throw 'Review the checkout and migration file line endings.'
        }
        if ($i -lt 4) { "$($Matches.name)|$($Matches.hash)|true" }
    }
    $expectedHistory = $history -join $lf
    $caText = [IO.File]::ReadAllText($SupabaseCa)
    $caMatch = [regex]::Match($caText, '(?s)\A\s*-----BEGIN CERTIFICATE-----\s*([a-zA-Z0-9+/=\s]+?)-----END CERTIFICATE-----\s*\z')
    if (!$caMatch.Success) { throw 'Expected one Supabase CA PEM certificate.' }
    $der = [Convert]::FromBase64String($caMatch.Groups[1].Value)
    $certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new($der)
    try {
        if ($certificate.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256).ToLowerInvariant() -cne
            '807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa') { throw 'Supabase CA fingerprint mismatch.' }
        $pem = $certificate.ExportCertificatePem()
    } finally { $certificate.Dispose() }

    $scratch = New-PrivateDirectory $ScratchDirectory
    $verifiedCa = Join-Path $scratch 'verified-ca.pem'
    [IO.File]::WriteAllText($verifiedCa, $pem + $lf, $utf8)
    $stage = 'strict TLS and source backup access'
    $backupPassword = Read-Private 'Existing approved Tapora backup database password'
    if (!$backupPassword) { throw 'A backup password is required.' }
    $sourceEnv = @{
        PGHOST = 'aws-1-eu-central-1.pooler.supabase.com'; PGPORT = '5432'; PGDATABASE = 'postgres'
        PGUSER = $BackupUser; PGPASSWORD = $backupPassword; PGCONNECT_TIMEOUT = '15'; PGCLIENTENCODING = 'UTF8'
        PGSSLMODE = 'verify-full'; PGSSLROOTCERT = $verifiedCa; PGSSLMINPROTOCOLVERSION = 'TLSv1.2'; PGGSSENCMODE = 'disable'
    }
    $commandArgs = @('-XwqAt', '-v', 'ON_ERROR_STOP=1', '-f', (Join-Path $PSScriptRoot 'verify-production-connection.sql'))
    $check = Invoke-LocalTool $psql $commandArgs -Environment $sourceEnv
    if ($check -cnotmatch ('^' + [regex]::Escape(($BackupUser -split '\.')[0]) + '\|17\|TLSv1\.[23]$')) {
        throw 'Source role, PostgreSQL major version or backend TLS did not match.'
    }

    $stage = 'shared snapshot, baseline manifest and age encryption'
    $backup = Get-SourceAndBackup $sourceEnv $expectedHistory
    $sourceEnv.Clear()
    $backupPassword = $null

    $stage = 'persisted archive digest and age decryption'
    $digest = (Get-FileHash -LiteralPath $backup.Archive -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText("$($backup.Archive).sha256", "$digest  $($backup.Name)" + $lf, $utf8)
    $storedHash = (Get-Content -Raw -LiteralPath "$($backup.Archive).sha256").Split(' ')[0]
    if ((Get-FileHash -LiteralPath $backup.Archive -Algorithm SHA256).Hash.ToLowerInvariant() -cne $storedHash) {
        throw 'Encrypted archive digest mismatch.'
    }
    $plaintext = Join-Path $scratch 'retail.dump'
    [void] (Invoke-LocalTool 'age' @('--decrypt', '-i', $AgeIdentityFile, '-o', $plaintext, $backup.Archive) -Seconds 900)
    $listing = Invoke-LocalTool $pgRestore @('--list', $plaintext)
    foreach ($table in 'tapora _prisma_migrations', 'tapora Receipt', 'tapora ReceiptItem', 'auth users',
                       'auth identities', 'auth sessions', 'auth mfa_factors') {
        if ($listing -cnotmatch ('(?m)^\d+; \d+ \d+ TABLE DATA ' + [regex]::Escape($table) + ' ')) {
            throw 'A required archive table entry is missing.'
        }
    }

    $stage = 'network-isolated PostgreSQL restore'
    $suffix = [guid]::NewGuid().ToString('N')
    $pgContainer = "tapora-restore-pg-$suffix"
    $authContainer = "tapora-restore-auth-$suffix"
    $localPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
    $commandArgs = @('run', '-d', '--pull=never', '--log-driver', 'none', '--name', $pgContainer, '--network', 'none',
        '--tmpfs', "/var/lib/postgresql/data:rw,nosuid,nodev,size=$RestoreMemory", '-e', 'POSTGRES_PASSWORD', 'postgres:17.12')
    [void] (Invoke-LocalTool 'docker' $commandArgs -Environment @{ POSTGRES_PASSWORD = $localPassword })
    Wait-Container @('exec', $pgContainer, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'postgres') 'PostgreSQL'
    $pg = @('exec', '-i', $pgContainer, 'psql', '-XwqAt', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1')
    if ((Invoke-LocalTool 'docker' ($pg + @('-c', 'SHOW server_version_num'))) -cne '170012') { throw 'Use PostgreSQL 17.12.' }
    [void] (Invoke-LocalTool 'docker' $pg -InputFile (Join-Path $PSScriptRoot 'windows-retail-restore.sql'))
    $commandArgs = @('exec', '-i', $pgContainer, 'pg_restore', '-w', '-U', 'postgres', '-d', 'postgres',
        '--no-owner', '--no-privileges', '--exit-on-error', '--single-transaction')
    [void] (Invoke-LocalTool 'docker' $commandArgs -InputFile $plaintext -Seconds 900)
    Remove-Item -LiteralPath $plaintext -Force

    $stage = 'full restored manifest comparison and disposable Auth identity'
    $restored = Invoke-LocalTool 'docker' $pg -InputText $manifestSql -Seconds 300
    Assert-Manifest $restored $expectedHistory
    if (($backup.Manifest -replace '\r\n', $lf) -cne ($restored -replace '\r\n', $lf)) { throw 'Source and restored manifests differ.' }
    $id = $DisposableAuthId.ToString()
    $sql = @"
SELECT count(*) FROM auth.users u WHERE u.id = '$id'::uuid AND u.email_confirmed_at IS NOT NULL
  AND u.is_super_admin IS NOT TRUE AND u.role = 'authenticated'
  AND EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = u.id AND i.provider = 'email')
  AND NOT EXISTS (SELECT 1 FROM tapora."User" t WHERE t.id = u.id AND t."isAdmin")
  AND NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = u.id AND f.status = 'verified');
"@
    if ((Invoke-LocalTool 'docker' ($pg + @('-c', $sql))) -cne '1') { throw 'Use an approved ordinary disposable identity.' }
    $jwt = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
    $authEnv = @{
        GOTRUE_API_HOST = '127.0.0.1'; GOTRUE_API_PORT = '9999'; API_EXTERNAL_URL = 'http://127.0.0.1:9999'
        GOTRUE_SITE_URL = 'http://127.0.0.1:9999'; GOTRUE_DB_DRIVER = 'postgres'; GOTRUE_DB_NAMESPACE = 'auth'
        GOTRUE_DB_DATABASE_URL = "postgresql://postgres:$localPassword@127.0.0.1:5432/postgres?search_path=auth,public,extensions"
        GOTRUE_JWT_SECRET = $jwt; GOTRUE_JWT_AUD = 'authenticated'; GOTRUE_JWT_ADMIN_ROLES = 'service_role'
        GOTRUE_DISABLE_SIGNUP = 'true'; GOTRUE_EXTERNAL_EMAIL_ENABLED = 'true'
    }
    $options = @('run', '-d', '--pull=never', '--log-driver', 'none', '--name', $authContainer, '--tmpfs', '/tmp:rw,nosuid,nodev,noexec', '--network', "container:$pgContainer")
    foreach ($key in $authEnv.Keys) { $options += '-e', $key }
    [void] (Invoke-LocalTool 'docker' ($options + 'supabase/gotrue:v2.199.0') -Environment $authEnv)
    Wait-Container @('exec', $authContainer, 'wget', '-q', '--spider', 'http://127.0.0.1:9999/health') 'GoTrue'
    Verify-Auth $authContainer $id

    $stage = 'operator recovery sign-off and backup freshness'
    Write-Host 'TLS, encrypted archive, restored manifest and disposable Auth login passed.'
    if ((Read-Host 'Type VERIFIED after confirming archive and separate key custody, and access to Auth provider recovery material') -cne 'VERIFIED') {
        throw 'Operator recovery sign-off is required.'
    }
    $age = [DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($backup.Time)
    if ($age.TotalHours -gt 24 -or $age.TotalSeconds -lt 0) { throw 'Snapshot is outside the 24-hour approval window.' }
    $attestation = "$ReleaseSha|$($backup.Time)|$digest"
} catch {
    throw "Retail backup verification stopped at $stage. No attestation was issued. See docs/backup-restore.md."
} finally {
    if ($sourceEnv) { $sourceEnv.Clear() }
    if ($authEnv) { $authEnv.Clear() }
    $backupPassword = $localPassword = $jwt = $null
    $cleanupFailed = $false
    foreach ($name in @($authContainer, $pgContainer)) {
        if (!$name) { continue }
        try {
            $matching = Invoke-LocalTool 'docker' @('ps', '-a', '--filter', ('name=^/' + $name + '$'), '--format', '{{.Names}}')
            if ($matching -ceq $name) { [void] (Invoke-LocalTool 'docker' @('rm', '-fv', $name)) }
        } catch { $cleanupFailed = $true; Write-Warning "Inspect and remove isolated Docker container $name." }
    }
    if ($scratch) {
        try { Remove-Item -LiteralPath $scratch -Recurse -Force }
        catch { $cleanupFailed = $true; Write-Warning 'Inspect and remove the new tapora-restore directory on the encrypted scratch volume.' }
    }
    if ($cleanupFailed) { throw 'Local cleanup did not complete. No attestation was issued.' }
}
Write-Host 'Keep the encrypted archive and digest in the approved private backup storage.'
Write-Host "TAPORA_RETAIL_VERIFIED_BACKUP=$attestation"
