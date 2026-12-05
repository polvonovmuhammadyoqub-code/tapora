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
