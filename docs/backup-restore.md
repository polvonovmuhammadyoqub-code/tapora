# Backup and restore runbook

TAPORA stores receipt, claim, refund, stock, consent and audit records in the private `tapora` PostgreSQL schema. Supabase Auth also holds the identities that own those records. Back up Auth through the chosen provider's supported recovery process. Record the Auth project and recovery point with the application dump. A recovered app database must resolve the same Supabase user UUIDs. Validate that relationship before reopening access. Protect identity and audit history as sensitive data.

## Before deploying

Use PostgreSQL 17 client tools for the current target. For a PostgreSQL 16 source, make a logical export and test the restore into an isolated PostgreSQL 17 database. PostgreSQL data volumes cannot be mounted across these major versions. Keep the libpq profiles for `tapora_backup` and `tapora_restore` with approved credentials, separate databases and TLS hostname verification. Run the commands on a trusted runner. Store dumps encrypted, restrict access, track their creation and delete expired copies under the approved retention policy.

```sh
umask 077
backup_dir=/secure/tapora-backups
stamp=$(date -u +%Y%m%dT%H%M%SZ)
pg_dump --dbname='service=tapora_backup' --schema=tapora --format=custom \
  --file="$backup_dir/tapora-$stamp.dump"
pg_restore --list "$backup_dir/tapora-$stamp.dump"
sha256sum "$backup_dir/tapora-$stamp.dump" > "$backup_dir/tapora-$stamp.dump.sha256"
```

The dump must include the tables, sequences if any, indexes, `_prisma_migrations`, the readiness view, and triggers in `tapora`. Check the encrypted copy is retrievable. Record the application commit, schema migration version, provider backup time, checksum and owner of the drill. Set the required recovery point and recovery time with the pilot operators and exercise them before going live. Use manual encrypted dumps for synthetic staging. Provider PITR availability depends on the database provider and plan. [Render PostgreSQL recovery options](https://render.com/docs/postgresql-backups)

### Reuse the existing Windows archive

Run this from the Windows machine that holds the archive. The listing prints only totals for archive entries. If Antigravity already encrypted the archive, verify it using the approved encryption tool and stage its decrypted contents in a restricted local directory for the restore. Keep the key in the approved secret store. [Supabase restore procedure](https://supabase.com/docs/guides/self-hosting/restore-from-platform)

```powershell
$bin = 'C:\Users\Student\Desktop\postgresql-17.12-3-windows-x64-binaries\pgsql\bin'
$dump = 'C:\Users\Student.tapora-backups\tapora-pre-m4-20261205.dump'
$ca = 'C:\Users\Student\Downloads\prod-ca-2021.crt'
Get-Item -LiteralPath $dump, $ca | Select-Object Name, Length, LastWriteTimeUtc
Get-FileHash -LiteralPath $dump -Algorithm SHA256
& "$bin\pg_restore.exe" --version
$toc = & "$bin\pg_restore.exe" --list $dump
if ($LASTEXITCODE -ne 0) { throw 'Archive listing failed.' }
$toc | Select-String 'TABLE DATA (auth (users|identities)|tapora _prisma_migrations) ' |
  ForEach-Object { $_.Matches.Value.Trim() } | Sort-Object -Unique
```

Before retrying a hung restore, inspect the isolated cluster's `postmaster.pid`, PostgreSQL log, and listening port. Match the process command line and data directory before stopping that cluster. Start `pg_ctl` with `-l <isolated-startup-log>` and `-w -t 30` so startup is bounded and the server writes to a file. Use a fresh local port and a disposable PostgreSQL 17 instance with compatible Supabase Auth roles and extensions. Start `pg_restore` with `-w --single-transaction --exit-on-error`, redirect stdout and stderr to restricted files, and bound the process with a ten-minute wait. If that wait expires, inspect those files and the isolated database's wait events before stopping the confirmed restore process. Do not use `--clean` on an existing database.

The archive listing alone cannot prove Auth recoverability. A successful restore must recover `auth.users`, `auth.identities`, their relationships and the `tapora` schema, and allow a disposable Auth stack to resolve the existing identity UUIDs. Compare only aggregate counts and constraints in reports. If the archive lacks Auth data or required dependencies, obtain and verify a supported Supabase backup before migration. Keep the encrypted copy and verify its checksum and decryption before removing temporary plaintext.

## Restore rehearsal

1. Create a fresh isolated restoration database on an approved instance. Check that `tapora_restore` resolves to it. Keep it disconnected from production traffic and use synthetic data for routine tests. Verify checksum before restoring.
2. Restore these records as the intended schema owner. Reapply the role grants for the isolated runtime login. Restoring to a new database avoids dropping objects in the source database.

```sh
sha256sum --check "$backup_dir/tapora-$stamp.dump.sha256"
pg_restore --dbname='service=tapora_restore' --exit-on-error --single-transaction \
  --no-owner --no-privileges "$backup_dir/tapora-$stamp.dump"
psql 'service=tapora_restore' -v runtime_role=tapora_runtime -f infra/postgres/runtime-grants.sql
psql 'service=tapora_restore' -c 'SELECT version FROM tapora."PilotReadiness";'
psql 'service=tapora_restore' -c \
  'SELECT migration_name, finished_at FROM tapora."_prisma_migrations" ORDER BY finished_at;'
```

3. Compare source-at-backup and restored receipt, line, refund, ledger and audit counts. Check that receipt totals equal summed lines and total refunds never exceed a receipt. Verify the restored runtime login can read readiness, ingest one synthetic sale, claim it, and query the report. Confirm the receipt claim stays private. Measure time to recover and capture pass or fail evidence.
4. For production recovery, freeze incoming writes, preserve the failed database for review, and reconcile any sales recorded after the recovery point with the fiscal POS using the original external sale IDs and idempotency keys. Coordinate Auth recovery with account operations. Invalidate open handoffs from before the restore and issue new ones for verified transactions after reopening. Promote only after the restore checks and operator sign-off.

## Fresh recovery point before the retail release

Use an approved private operator host, PostgreSQL 17 clients, and an isolated PostgreSQL 17 restore target with the Supabase Auth dependencies. Keep the production project, any backup and the restore target distinct. GitHub’s production migration role can check and migrate `tapora`. An authorized backup identity must be able to read both `tapora` and `auth`, including protected Auth rows. Keep its credentials in the approved libpq service profiles or secret store. Store the backup only in approved encrypted storage, with the decryption key kept separately.

1. Use the existing approved source credentials and name the libpq profile `tapora_backup`. Confirm the Tapora project endpoint, dedicated role, expected four migration records and hostname-verified TLS before opening the snapshot. Check the restore profile separately against an empty isolated database. Provision only the extensions and roles required by the archive on the isolated instance. If a scoped logical restore cannot recover the needed Auth dependencies, use a supported Supabase backup and verify the restored result before continuing. [Supabase recovery guidance](https://supabase.com/docs/guides/self-hosting/restore-from-platform)
2. From the workflow checkout, open `psql 'service=tapora_backup' -Xw -v ON_ERROR_STOP=1`. Start the snapshot below. Save the UTC timestamp as the backup time. Keep the transaction open until the dump finishes so the counts and dump use the same snapshot. Run the rehearsal in a quiet window and close the transaction promptly.

   ```sql
   BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
   SELECT pg_export_snapshot(), to_char(transaction_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
   \pset format unaligned
   \pset tuples_only on
   \o /secure/tapora-backups/retail-source.manifest
   \i infra/postgres/verify-retail-backup.sql
   \o
   ```

3. In a second operator shell with the same source profile, set `snapshot` to the exported snapshot ID and `backup_utc` to the UTC time above. Supply the approved public age recipient in `AGE_RECIPIENT`. Use a new filename and fail if either side of the pipeline fails. The archive contains account, session and MFA data. Keep it out of GitHub Actions artifacts, chat and public storage.

   ```bash
   set -euo pipefail
   umask 077
   archive="/secure/tapora-backups/retail-${backup_utc:?}.dump.age"
   test ! -e "$archive" && test ! -e "$archive.partial"
   timeout 15m pg_dump --dbname='service=tapora_backup' --no-password --snapshot="${snapshot:?}" \
     --schema=tapora --schema=auth --format=custom |
     age --encrypt -r "${AGE_RECIPIENT:?}" -o "$archive.partial"
   mv -- "$archive.partial" "$archive"
   sha256sum "$archive" > "$archive.sha256"
   ```

   Return to the snapshot session and enter `COMMIT;` after the dump succeeds. Enter `ROLLBACK;` and securely remove the incomplete encrypted file if the export fails.

4. Retrieve the encrypted copy from its approved storage and verify the digest. With the private age key from the separate secret store, decrypt into a mode-0700 scratch directory on approved encrypted storage. Verify archive entries for `tapora._prisma_migrations`, receipts and items, `auth.users`, `auth.identities`, `auth.sessions`, and `auth.mfa_factors`. Restore into the fresh isolated target using the existing `tapora_restore` profile. Keep application mail, Telegram, callbacks and other outbound integrations disabled there.

   ```bash
   set -euo pipefail
   umask 077
   sha256sum --check "$archive.sha256"
   scratch=$(mktemp -d /secure/tapora-backups/restore.XXXXXXXX)
   trap 'rm -rf -- "$scratch"' EXIT
   age --decrypt -i "${AGE_IDENTITY_FILE:?}" -o "$scratch/retail.dump" "$archive"
   pg_restore --list "$scratch/retail.dump" > "$scratch/toc"
   for table in 'tapora _prisma_migrations' 'tapora Receipt' 'tapora ReceiptItem' \
     'auth users' 'auth identities' 'auth sessions' 'auth mfa_factors'; do
     grep -Fq "TABLE DATA $table " "$scratch/toc"
   done
   timeout 15m pg_restore --dbname='service=tapora_restore' -w --exit-on-error --single-transaction \
     --no-owner --no-privileges "$scratch/retail.dump" > "$scratch/restore.log" 2>&1
   psql 'service=tapora_restore' -XwqAt -v ON_ERROR_STOP=1 -f infra/postgres/verify-retail-backup.sql \
     > "$scratch/restored.manifest"
   cmp /secure/tapora-backups/retail-source.manifest "$scratch/restored.manifest"
   ```

5. Require a matching manifest, the four expected checksums, all restored and validated foreign keys, and zero unexplained identity or receipt-integrity discrepancies. Verify that the matching isolated Auth server can resolve existing user UUIDs and authenticate an approved disposable identity. A database-only restore does not restore Supabase provider settings, signing keys, mail settings or secrets. Record their recovery location separately without copying values into the manifest. Record the restore outcome, trusted archive location, timestamp, encrypted archive SHA-256 and reviewer in the private release record. Compare or report aggregates only. Remove temporary plaintext and destroy the isolated production-data rehearsal after verification.
6. Only after those checks pass, enter a GitHub **production** environment variable named `TAPORA_RETAIL_VERIFIED_BACKUP`. Its value is `<pinned-release-sha>|<UTC-backup-time>|<encrypted-archive-sha256>` with UTC time formatted `YYYY-MM-DDTHH:MM:SSZ`. The protected apply job evaluates the attestation after GitHub approval and accepts a backup taken within the previous 24 hours. The reviewer checks the actual private restore evidence before approving. The variable records that verification and does not contain credentials or the backup itself.

## Windows retail backup and restore

> This procedure is tied to the pinned release and expects the four migrations that existed before the retail release. Production has had six since 9 December 2026, so the script now stops with `Unexpected pre-retail migration history`. Use the [GitHub Actions backup](#github-actions-retail-backup-and-restore) for current production.

Schedule an approved operator window with the backup and release reviewers. This procedure reads the hosted Tapora database and rehearses recovery in a temporary, network-isolated Docker Desktop Linux database. Run it privately in PowerShell 7.4 or newer with transcription and tracing disabled. Use the installed PostgreSQL 17.12 tools, age, Docker Desktop Linux engine, supabase/gotrue:v2.199.0 and postgres:17.12. Keep the scratch path on a local BitLocker-encrypted volume outside sync folders. Restrict access to both backup and scratch parent directories. The script creates a private ACL for the working scratch directory. Allow enough Docker Desktop RAM for the restored database and PostgreSQL indexes. Docker's temporary data directory uses RAM-backed storage.

Use the approved backup login with read access to every row in both schemas. The default is the project's previously approved postgres pooler login. To use another approved dedicated backup login, pass BackupUser with its project-qualified pooler username. Supply the password through the private prompt. Have the UUID and current credentials of one previously approved, confirmed disposable email account that is present at backup time and has no privileges or enrolled MFA. The test uses only this identity and only the isolated instance. Arrange approval separately if no such identity exists.

Reuse the approved age key or, if needed, use age-keygen with its output file set to a restricted path in approved encrypted key storage. Keep the private age identity separate from the archive. Provide only its public age recipient on the command line. Independently confirm that OAuth, Auth signing, mail and provider recovery settings are retrievable from their existing separate secret stores. This archive covers Auth database records.

Run the following in a new directory so local changes are preserved. Read the exact 40-character RELEASE_SHA in the reviewed production workflow. The release and workflow pin are kept in separate commits.

```powershell
git -c core.autocrlf=false clone --branch release/retail-pilot-rc https://github.com/polvonovmuhammadyoqub-code/tapora.git tapora-retail-rc
if ($LASTEXITCODE -ne 0) { throw 'Could not clone the reviewed Tapora release.' }
Set-Location tapora-retail-rc
$release = Read-Host 'Exact reviewed RELEASE_SHA'
if ($release -cnotmatch '^[a-f0-9]{40}$') { throw 'Expected the reviewed 40-character SHA.' }
git -c core.autocrlf=false switch --detach $release
if ($LASTEXITCODE -ne 0) { throw 'Could not check out the pinned release.' }

$backup = @{
    ReleaseSha       = $release
    PostgresBin      = Read-Host 'Full path to the PostgreSQL 17.12 bin directory'
    SupabaseCa       = Read-Host 'Full path to the reviewed Supabase CA certificate'
    ArchiveDirectory = Read-Host 'Approved private encrypted backup directory'
    ScratchDirectory = Read-Host 'Approved local encrypted scratch directory'
    AgeRecipient     = Read-Host 'Public age recipient'
    AgeIdentityFile  = Read-Host 'Path to the separate private age identity file'
    DisposableAuthId = Read-Host 'Approved disposable Auth account UUID'
}
.\infra\postgres\backup-retail-windows.ps1 @backup
```

The script imports the same exported read-only snapshot into the source manifest query and pg_dump. It streams the dump into age, re-reads and checks the encrypted file, decrypts that file and restores it into a fresh PostgreSQL container without a network or published port. It compares the complete verification manifests for all table counts, constraints, indexes, migration history and business-integrity checks. GoTrue then runs on the restored database within the same isolated loopback network and signs in the disposable identity. Verify that the restored UUID matches on login and session lookup. Confirm the encrypted archive and separate key custody and Auth provider recovery material at the final sign-off prompt. The operator records reviewer, duration and trusted archive location in the private release record. Copy only the emitted attestation value to the production environment variable.

If a stage fails, leave the variable unset and keep any complete encrypted archive. To diagnose locally, use the failing stage and PostgreSQL/GoTrue status in the private operator window. Avoid copying logs from a production-data restore into chat or GitHub. If the scope needs additional hosted extensions or roles, confirm the dependencies from the archive and use approved isolated equivalents or the supported Supabase recovery procedure above. Attest only after the complete source/restored comparison and disposable login pass. On an interrupted run, remove only its uniquely named tapora-restore containers and newly created private scratch directory. Deleting plaintext on the encrypted volume handles the temporary files without requiring raw disk overwrites. Restore and verify again with a fresh snapshot if the 24-hour attestation window expires.

## GitHub Actions retail backup and restore

Use this option when the approved Windows host cannot run Docker and PostgreSQL. It expects the six migrations recorded in production since the retail release and performs the same data checks on a dedicated ephemeral Linux runner. The synthetic workflow must pass first. Production access requires a separate GitHub environment approval. The production workflow shares a concurrency group with the controlled migration workflow, so the snapshot and migration jobs cannot overlap.

### Choose the backup destination

The workflow uses an approved **Backblaze B2** account under independent storage custody. B2 Native verifies the bucket and key scope, accepts an upload checksum, reports compliance Object Lock on each file, and retrieves the exact file ID. The job also verifies SHA-256, compares downloaded ciphertext byte for byte, and decrypts with age before restore. B2 server-side encryption protects the already-encrypted files.

- **Cloudflare R2** supports private buckets and native bucket lock rules, with 10 GB-month of Standard storage included. Its S3 API lacks bucket versioning and per-object Object Lock operations. Matching the file-ID and retention checks would need a separate management API integration and a different recovery contract. [R2 bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/) · [R2 S3 feature matrix](https://developers.cloudflare.com/r2/api/s3/api/) · [R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- **Supabase Storage** inside the live Tapora project shares its administration and deletion boundary. Supabase database backups exclude Storage object contents. Its public-alpha Storage versioning is unavailable through the S3 interface. [Supabase database backups](https://supabase.com/docs/guides/platform/backups) · [Storage versioning](https://supabase.com/docs/guides/storage/buckets/object-versioning)
- **Render Free and public GitHub artifacts** cannot provide independent durable private custody. Render's free filesystem is ephemeral and signed-in readers of the public Tapora repository can download artifacts. [Render Free](https://render.com/docs/free#local-files-lost-on-redeploy) · [GitHub artifact access](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts)

A small pilot can fit within B2's first **10 GB** of storage and included egress. At the published pay-as-you-go rate, storage above the allowance is **USD 6.95 per TB per month**, before other charges or taxes. Include retained file versions in the estimate and verify the account's billing requirements before enrollment. The workflow supports individual encrypted objects up to 5 GB and needs cloud runner RAM for restoration. [Backblaze pricing](https://www.backblaze.com/cloud-storage/pricing)

### One-time setup

1. A responsible adult or organization custodian uses an existing approved B2 account or handles approved account enrollment. Use a dedicated **Private** bucket with **Object Lock** and **SSE-B2** enabled. Set default retention to **Compliance**, at least **7 days** or the longer approved recovery period. Check lifecycle rules against the agreed retention. Keep the age identity under separate custody. The restoration workflow uses a restricted copy of the age key and cannot administer the bucket or change retention. [B2 Object Lock](https://www.backblaze.com/docs/cloud-storage-object-lock)
2. On the custodian's trusted Windows computer, use the [PowerShell 5.1 key helper](../infra/postgres/new-tapora-b2-backup-key.ps1). Turn off transcription, screen sharing, Windows clipboard history and clipboard sync during handoff. The script uses hidden administrator prompts and confirms the bucket controls before it creates one 48-hour key. It verifies the issued key against the exact bucket, prefix and permissions used by CI. It copies only the restricted credentials to the clipboard, one at a time. Paste directly into the protected GitHub environment or the approved vault. Leave audit policies intact. If the host requires transcription or blocks the script, use a custodian-approved alternative rather than changing those policies. The Native API request template below is also available. [B2 key API](https://www.backblaze.com/apidocs/b2-create-key)
3. Create a GitHub environment named **production-backup**. Select **Selected branches and tags** and allow only **main** with no tag rule. Add an independent required reviewer, enable **Prevent self-review** and disable **Allow administrators to bypass configured protection rules**. Enter the variables and secrets below only in this environment. Keep the existing **production** migration environment. [GitHub environments](https://github.com/polvonovmuhammadyoqub-code/tapora/settings/environments)
4. Use the already approved Tapora database backup login with access to every row in `tapora` and `auth`. Supply its project-qualified session-pooler username. Confirm the approved disposable email identity already exists and has no staff membership, admin privileges or MFA factors. Confirm separate custody of the age key and recovery access to provider, signing, mail and OAuth settings.

**B2 key request body**. Replace `ACCOUNT_ID` with the custodian's B2 account ID and `BUCKET_ID` with the ID of the approved bucket. The sample requests a two-day key. Expire or revoke it when the approved drill is complete.

```json
{
  "accountId": "ACCOUNT_ID",
  "keyName": "tapora-retail-backup",
  "bucketIds": ["BUCKET_ID"],
  "namePrefix": "tapora/retail/",
  "validDurationInSeconds": 172800,
  "capabilities": [
    "listBuckets", "listFiles", "readBucketEncryption", "readBucketRetentions",
    "readFiles", "readFileRetentions", "writeFiles"
  ]
}
```

| GitHub environment variables | Purpose |
| --- | --- |
| `TAPORA_BACKUP_BUCKET` | Approved private B2 bucket name |
| `TAPORA_BACKUP_BUCKET_ID` | Immutable ID of that bucket |
| `TAPORA_BACKUP_USER` | Existing project-qualified Tapora backup login |
| `TAPORA_BACKUP_AGE_RECIPIENT` | Public age recipient |

| GitHub environment secrets | Purpose |
| --- | --- |
| `TAPORA_BACKUP_B2_KEY_ID` | Restricted B2 application key ID |
| `TAPORA_BACKUP_B2_APPLICATION_KEY` | Restricted B2 application key |
| `TAPORA_BACKUP_PASSWORD` | Existing backup database password |
| `TAPORA_BACKUP_AGE_IDENTITY` | Matching native age private identity line under separate custody |
| `TAPORA_BACKUP_AUTH_ID` | Approved disposable Auth UUID |
| `TAPORA_BACKUP_AUTH_EMAIL` | Disposable Auth email |
| `TAPORA_BACKUP_AUTH_PASSWORD` | Current disposable Auth password |

### Operator sequence

1. After approved merge and passing synthetic CI, run the existing production migration workflow in **status** mode on `main`. Confirm that all six reviewed migrations are recorded with zero schema drift. The backup shares a concurrency group with the migration and Super Admin workflows, so settle any run of theirs that is still waiting for approval, or the backup stays queued behind it. [Protected migration workflow](https://github.com/polvonovmuhammadyoqub-code/tapora/actions/workflows/prod-migration.yml)
2. Dispatch **Tapora Production Retail Backup (Controlled)** from `main`. The independent reviewer confirms the exact pinned release, approved backup credentials and identity, bucket retention and key custody before approving production access. The job verifies strict client and upstream PostgreSQL TLS, checks the source migration history, exports one snapshot and imports it for the manifest and dump. It encrypts the dump and manifest, retrieves the exact private B2 file IDs, verifies integrity and restores PostgreSQL 17.12 and GoTrue v2.199.0 in a network-isolated Docker namespace with no published ports. It compares all verification manifest entries and checks the disposable password grant and authenticated `/user` lookup against the UUID. [Protected backup workflow](https://github.com/polvonovmuhammadyoqub-code/tapora/actions/workflows/prod-retail-backup.yml)
3. Require the successful run and its summary. Save the private release record with reviewer, trusted object prefix and B2 file IDs, archive hash, duration and key custody. Copy only the attestation value into `TAPORA_RETAIL_VERIFIED_BACKUP` in the existing **production** migration environment. The timestamp is the source snapshot time and the freshness limit remains 24 hours. A separate reviewer must still authorize **apply**. This backup workflow cannot apply migrations or change environment variables.
4. If any stage fails, leave the variable unset. Any completed B2 writes are encrypted and can be evaluated under the approved retention process. Treat absent verification as a release blocker. Unsupported hosted extensions, oversized archives or storage-policy errors need approved recovery handling. See the Supabase recovery procedure above. This implementation uses single-object B2 uploads up to 5 GB and needs enough runner RAM for the ciphertext round trip and isolated restore. It never spills production plaintext to persistent runner storage. Production failure output names the failed stage and suppresses raw native diagnostics.

The CI rehearsal uses real PostgreSQL, GoTrue and age with synthetic data and a local Backblaze Native API contract fixture. A live Backblaze bucket and Supabase rehearsal requires the configured production approval and is separate from CI.

### Restore a cloud backup

Rehearse on a trusted Linux machine with Docker, age and an encrypted disk. The database archive contains account, session and MFA data. Keep it, the age key and command output private.

1. From the successful run's summary, note the B2 prefix, the database and manifest object versions, and the SHA-256, which is the last part of the attestation. Download both exact versions from the private bucket as `database.dump.age` and `source.manifest.age` into a new directory with mode 0700. Use a B2 key with read access to the `tapora/retail/` prefix. The backup key expires after 48 hours, so the custodian may need to issue a new one.
2. From a checkout of `main`, set `backup_dir` to that directory, `AGE_IDENTITY_FILE` to the private age key file and `expected_sha256` to the recorded SHA-256. Check, decrypt and restore into a new container that has no network:

   ```bash
   set -euo pipefail
   umask 077
   source infra/postgres/cloud-backup-images.env
   printf '%s  %s\n' "${expected_sha256:?}" "${backup_dir:?}/database.dump.age" | sha256sum --check
   age -d -i "${AGE_IDENTITY_FILE:?}" -o "$backup_dir/restore.dump" "$backup_dir/database.dump.age"
   age -d -i "$AGE_IDENTITY_FILE" -o "$backup_dir/source.manifest" "$backup_dir/source.manifest.age"

   export POSTGRES_PASSWORD=$(openssl rand -hex 32)
   docker run -d --name tapora-restore --network none --log-driver none \
     --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=6g -e POSTGRES_PASSWORD "$POSTGRES_IMAGE"
   until docker exec tapora-restore pg_isready -h 127.0.0.1 -U postgres; do sleep 1; done
   pg() { docker exec -i tapora-restore psql -XwqAt -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }
   pg < infra/postgres/windows-retail-restore.sql
   docker exec -i tapora-restore pg_restore -w -U postgres -d postgres --no-owner --no-privileges \
     --exit-on-error --single-transaction < "$backup_dir/restore.dump"
   ```

3. Compare the restored database with the manifest taken from production at backup time. No output from `cmp` means that they match.

   ```bash
   pg < infra/postgres/verify-retail-backup.sql > "$backup_dir/restored.manifest"
   cmp "$backup_dir/source.manifest" "$backup_dir/restored.manifest"
   ```

4. Remove the container and the decrypted files when the rehearsal ends:

   ```bash
   docker rm -fv tapora-restore
   rm -- "$backup_dir/restore.dump" "$backup_dir/source.manifest" "$backup_dir/restored.manifest"
   ```

These steps prove that the archive can be recovered. They do not put it back into production. Loading `auth` into a hosted Supabase project has not been rehearsed, because the project already has its own `auth` schema. For a real recovery, follow step 4 of the [restore rehearsal](#restore-rehearsal) and the [Supabase restore procedure](https://supabase.com/docs/guides/self-hosting/restore-from-platform), and agree the target with the project owner first.

### Synthetic store rehearsal if the release remains blocked

Use the isolated PostgreSQL and GoTrue stack in the [TAPORA CI workflow](https://github.com/polvonovmuhammadyoqub-code/tapora/actions/workflows/ci.yml). Its GitHub-hosted job provisions, seeds and destroys the stack, tests cashier checkout, NFC and QR pairing, the guest PDF, wallet, offline retries, and account permissions in Chromium and WebKit, and publishes synthetic visual QA. It uses disposable accounts with `tapora.test` addresses and a mock Telegram transport. It produces no production backup attestation. Use the checkout drill in the [retail runbook](retail-pilot-release.md#hardware-and-live-smoke-tests) with invented sales and dedicated test tags only. Keep the store's fiscal POS and printer operating normally and defer live Tapora pilot receipts until the verified backup and separately approved release are complete.
