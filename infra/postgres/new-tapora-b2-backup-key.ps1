#requires -Version 5.1
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Set-PSDebug -Off
$DebugPreference = $VerbosePreference = $ProgressPreference = 'SilentlyContinue'
$prefix = 'tapora/retail/'
$caps = @('listBuckets','listFiles','readBucketEncryption','readBucketRetentions',
          'readFiles','readFileRetentions','writeFiles')
$stage = 'local checks'
$secureId = $secureKey = $admin = $newKey = $verified = $headers = $null
$issued = $clipboardUsed = $false
$previousTls = [Net.ServicePointManager]::SecurityProtocol
$http = @{ UseBasicParsing = $true; TimeoutSec = 30; MaximumRedirection = 0; ErrorAction = 'Stop' }

function Authorize-B2([string] $Id, [string] $Key) {
    $bytes = [Text.Encoding]::UTF8.GetBytes($Id + ':' + $Key)
    try {
        $auth = @{ Authorization = 'Basic ' + [Convert]::ToBase64String($bytes) }
        Invoke-RestMethod @http -Method Get -Headers $auth -Uri 'https://api.backblazeb2.com/b2api/v4/b2_authorize_account'
    } finally {
        [Array]::Clear($bytes, 0, $bytes.Length)
        if ($auth) { $auth.Clear() }
    }
}

function Invoke-B2Post([string] $Action, [hashtable] $Body) {
    Invoke-RestMethod @http -Method Post -Uri ($api + $Action) -Headers $headers `
        -ContentType 'application/json' -Body ($Body | ConvertTo-Json -Compress)
}

function Copy-Secret([string] $Value, [string] $Name) {
    if ((Read-Host "Type COPY to copy $Name") -cne 'COPY') { throw 'Handoff cancelled.' }
    $script:clipboardUsed = $true
    Set-Clipboard -Value $Value
    [void] (Read-Host "Paste into $Name in GitHub or the approved vault, save, then press Enter")
    Set-Clipboard -Value ' '
    $script:clipboardUsed = $false
}

try {
    [void] (Get-Command Set-Clipboard)
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $bucketName = Read-Host 'Approved B2 bucket name'
    $bucketId = Read-Host 'Approved B2 bucket ID'
    if ($bucketName -cnotmatch '^[A-Za-z0-9-]{6,50}$' -or $bucketId -cnotmatch '^[a-f0-9]{24,64}$') {
        throw 'Invalid bucket name or ID.'
    }

    $stage = 'Backblaze administrator authorization'
    $secureId = Read-Host 'Custodian administrative B2 key ID' -AsSecureString
    $secureKey = Read-Host 'Custodian administrative B2 application key' -AsSecureString
    if ($secureId.Length -eq 0 -or $secureKey.Length -eq 0) { throw 'Missing credentials.' }
    $admin = Authorize-B2 ([Net.NetworkCredential]::new('', $secureId).Password) `
        ([Net.NetworkCredential]::new('', $secureKey).Password)
    $secureId.Dispose()
    $secureKey.Dispose()
    $secureId = $secureKey = $null
    $storage = $admin.apiInfo.storageApi
    if ($storage.apiUrl -cnotmatch '^https://api[0-9]+\.backblazeb2\.com$' -or
        $admin.accountId -cnotmatch '^[a-f0-9]+$' -or
        'writeKeys' -cnotin @($storage.allowed.capabilities)) { throw 'Administrator authorization is insufficient.' }
    $api = $storage.apiUrl + '/b2api/v4/'
    $headers = @{ Authorization = $admin.authorizationToken }

    $stage = 'private bucket, encryption and compliance retention checks'
    $result = Invoke-B2Post 'b2_list_buckets' @{ accountId = $admin.accountId; bucketId = $bucketId }
    $buckets = @($result.buckets)
    if ($buckets.Count -ne 1) { throw 'Expected one bucket.' }
    $bucket = $buckets[0]
    $lock = $bucket.fileLockConfiguration
    $retention = $lock.value.defaultRetention
    $period = $retention.period
    $sse = $bucket.defaultServerSideEncryption
    if ($bucket.bucketId -cne $bucketId -or $bucket.bucketName -cne $bucketName -or
        $bucket.bucketType -cne 'allPrivate' -or
        $sse.isClientAuthorizedToRead -ne $true -or
        $sse.value.mode -cne 'SSE-B2' -or $sse.value.algorithm -cne 'AES256' -or
        $lock.isClientAuthorizedToRead -ne $true -or $lock.value.isFileLockEnabled -ne $true -or
        $retention.mode -cne 'compliance' -or
        !(($period.unit -ceq 'days' -and $period.duration -ge 7) -or
          ($period.unit -ceq 'years' -and $period.duration -ge 1))) {
        throw 'Bucket controls did not match.'
    }

    $stage = 'independent custodian confirmation'
    Write-Host "Verified private, compliance-locked bucket $bucketName."
    if ((Read-Host 'Type CREATE to issue one 48-hour backup key') -cne 'CREATE') { throw 'Cancelled.' }
    $stage = 'restricted key creation'
    $issued = $true
    $newKey = Invoke-B2Post 'b2_create_key' @{
        accountId = $admin.accountId
        keyName = 'tapora-retail-backup-' + [DateTime]::UtcNow.ToString('yyyyMMddHHmmss')
        bucketIds = @($bucketId)
        namePrefix = $prefix
        validDurationInSeconds = 172800
        capabilities = $caps
    }
    $headers.Clear()
    $admin = $null

    $stage = 'new key scope and expiration verification'
    $expires = [DateTimeOffset]::FromUnixTimeMilliseconds([long] $newKey.expirationTimestamp)
    $hours = ($expires - [DateTimeOffset]::UtcNow).TotalHours
    if ($hours -lt 47.9 -or $hours -gt 48.1 -or !$newKey.applicationKeyId -or !$newKey.applicationKey) {
        throw 'Unexpected expiry or incomplete key response.'
    }
    $verified = Authorize-B2 $newKey.applicationKeyId $newKey.applicationKey
    $allowed = $verified.apiInfo.storageApi.allowed
    $allowedBuckets = @($allowed.buckets)
    if ($allowedBuckets.Count -ne 1 -or $allowedBuckets[0].id -cne $bucketId -or
        $allowedBuckets[0].name -cne $bucketName -or $allowed.namePrefix -cne $prefix -or
        @(Compare-Object -CaseSensitive @($caps) @($allowed.capabilities)).Count -ne 0) {
        throw 'Issued key scope did not match.'
    }
    Write-Host ('Verified key expires at ' + $expires.UtcDateTime.ToString('yyyy-MM-dd HH:mm:ss') + ' UTC.')
    $stage = 'protected clipboard handoff'
    Copy-Secret $newKey.applicationKeyId 'TAPORA_BACKUP_B2_KEY_ID'
    Copy-Secret $newKey.applicationKey 'TAPORA_BACKUP_B2_APPLICATION_KEY'
    Write-Host 'Handoff complete. Revoke the short-lived key after the approved backup.'
} catch {
    # Native errors and response bodies can contain sensitive material.
    Write-Host "Stopped during $stage. No credentials were printed."
    if ($issued) {
        Write-Host 'A key may have been created. Revoke any unused tapora-retail-backup key in B2 before retrying.'
    }
    exit 1
} finally {
    if ($clipboardUsed) {
        try { Set-Clipboard -Value ' ' } catch { Write-Host 'Clear the clipboard now.' }
    }
    if ($secureId) { $secureId.Dispose() }
    if ($secureKey) { $secureKey.Dispose() }
    if ($headers) { $headers.Clear() }
    $admin = $newKey = $verified = $headers = $storage = $null
    [Net.ServicePointManager]::SecurityProtocol = $previousTls
}
