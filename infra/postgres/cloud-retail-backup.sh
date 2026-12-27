#!/usr/bin/env bash
set +x
set -euo pipefail
# Failed metadata, retention and integrity checks must abort the storage command substitutions.
shopt -s inherit_errexit
umask 077
ulimit -c 0

mode=${1:?Specify production or synthetic}
[[ "$mode" == production || "$mode" == synthetic ]]
control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$control/cloud-backup-images.env"
source "$control/cloud-backup-storage.sh"
exec 3>&1 4>&2
stage='preparation'
scratch=
tag=
local_pg=
local_auth=
cleanup() {
  local rc=$? failed=0
  trap - EXIT
  if [[ -n "$tag" ]]; then
    local ids
    if ids=$(timeout 20s docker ps -aq --filter "label=org.tapora.backup=$tag"); then
      if [[ -n "$ids" ]]; then
        # IDs match only the unique per-run label, in reverse creation order.
        local id
        while read -r id; do
          timeout 25s docker rm -fv "$id" >/dev/null 2>&1 || failed=1
        done <<< "$ids"
      fi
    else
      failed=1
    fi
  fi
  if [[ -n "$scratch" ]]; then
    rm -rf -- "$scratch" || failed=1
  fi
  if (( failed )); then
    echo 'Backup cleanup did not complete. No verification was issued.' >&4
    exit 1
  fi
  if (( rc )); then
    printf 'Cloud backup stopped during %s. No verification was issued.\n' "$stage" >&4
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Plaintext and native diagnostics never touch the workspace or runner storage.
[[ $(stat -f -c %T /dev/shm) == tmpfs ]]
scratch=$(mktemp -d /dev/shm/tapora-cloud-backup.XXXXXXXX)
tag="tapora-$(openssl rand -hex 12)"
local_pg="$tag-pg"
local_auth="$tag-auth"
chmod 700 "$scratch"
exec >/dev/null
if [[ "$mode" == production ]]; then exec 2>&1; fi
[[ $(awk 'END {print NR}' /proc/swaps) == 1 ]]
case "$mode" in
  production)
    [[ ${GITHUB_REPOSITORY:-} == polvonovmuhammadyoqub-code/tapora &&
       ${GITHUB_REF:-} == refs/heads/main && ${GITHUB_EVENT_NAME:-} == workflow_dispatch ]]
    : "${TAPORA_BACKUP_PASSWORD:?}" "${CA_PATH:?}" "${GITHUB_STEP_SUMMARY:?}"
    export PGHOST=aws-1-eu-central-1.pooler.supabase.com PGPORT=5432 PGDATABASE=postgres
    export PGUSER="${TAPORA_BACKUP_USER:?}" PGPASSWORD="$TAPORA_BACKUP_PASSWORD"
    [[ "$PGUSER" =~ ^(postgres|[a-z][a-z0-9_]*_backup)\.jqbrttxqchesgomfhtwp$ ]]
    export PGSSLMODE=verify-full PGSSLROOTCERT=/verified-ca.pem PGGSSENCMODE=disable PGSSLMINPROTOCOLVERSION=TLSv1.2
    mount=(--mount "type=bind,src=$CA_PATH,dst=/verified-ca.pem,readonly")
    ;;
  synthetic)
    # Loopback only. This mode cannot be used as a hosted backup source.
    [[ ${PGHOST:-} == 127.0.0.1 && ${PGPORT:-} =~ ^[0-9]+$ &&
       ${PGDATABASE:-} == postgres && ${PGUSER:-} == postgres ]]
    export PGSSLMODE=disable PGSSLROOTCERT= PGGSSENCMODE=disable PGSSLMINPROTOCOLVERSION=TLSv1.2
    mount=()
    ;;
esac
unset TAPORA_BACKUP_PASSWORD
export PGCONNECT_TIMEOUT=15 PGCLIENTENCODING=UTF8
: "${RELEASE_SHA:?}" "${AGE_RECIPIENT:?}" "${AGE_IDENTITY:?}" "${DISPOSABLE_AUTH_ID:?}" \
  "${DISPOSABLE_AUTH_EMAIL:?}" "${DISPOSABLE_AUTH_PASSWORD:?}"
[[ "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ && "$AGE_RECIPIENT" =~ ^age1[0-9a-z]+$ &&
   "$DISPOSABLE_AUTH_ID" =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ ]]
printf '%s\n' "$AGE_IDENTITY" > "$scratch/identity"
unset AGE_IDENTITY
[[ $(age-keygen -y "$scratch/identity") == "$AGE_RECIPIENT" ]]

cd -- "${RELEASE_DIRECTORY:?}"
[[ $(git rev-parse HEAD) == "$RELEASE_SHA" ]]
sha256sum --check --status "$control/retail-migrations.sha256"
mapfile -t migration_files < <(find server/prisma/migrations -name migration.sql -type f)
[[ ${#migration_files[@]} == 6 ]]
# Production has recorded all six reviewed migrations since the 9 December retail release.
expected=$(awk '{split($2,p,"/"); print p[4] "|" $1 "|true"}' "$control/retail-migrations.sha256")
readiness=20261206010000_retail_onboarding

source_client() {
  local limit=$1
  shift
  timeout --kill-after=5s "$limit" docker run --rm -i --pull=never --log-driver none \
    --label "org.tapora.backup=$tag" --network host "${mount[@]}" \
    -e PGHOST -e PGPORT -e PGDATABASE -e PGUSER -e PGPASSWORD -e PGSSLMODE -e PGSSLROOTCERT \
    -e PGGSSENCMODE -e PGSSLMINPROTOCOLVERSION -e PGCONNECT_TIMEOUT -e PGCLIENTENCODING \
    "$POSTGRES_IMAGE" "$@"
}
verify_manifest() {
  local file=$1
  [[ $(grep -E '^[0-9]{14}_' "$file") == "$expected" ]]
  grep -Fxq "readiness|$readiness" "$file"
  local check
  for check in identities_without_auth_user owned_receipts_without_auth_user receipts_with_wrong_line_total receipts_over_refunded; do
    grep -Fxq "$check|0" "$file"
  done
  if grep -Eq '^(foreign_key|constraint)\|[^|]+\|false\|' "$file"; then return 1; fi
}
stage='approved object storage and source TLS'
check_backup_storage
observation=$(source_client 45s psql -XwqAt -v ON_ERROR_STOP=1 < "$control/verify-production-connection.sql")
if [[ "$mode" == production ]]; then
  [[ "$observation" == "${PGUSER%.*}|17|TLSv1.2" || "$observation" == "${PGUSER%.*}|17|TLSv1.3" ]]
else
  [[ "$observation" == 'postgres|17|unencrypted' ]]
fi

stage='shared source snapshot, history and encryption'
coproc SNAPSHOT { source_client 22m psql -XwqAt -v ON_ERROR_STOP=1; }
snapshot_pid=$SNAPSHOT_PID
exec {snapshot_in}>&"${SNAPSHOT[1]}" {snapshot_out}<&"${SNAPSHOT[0]}"
printf '%s\n' 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;' \
  "SET LOCAL idle_in_transaction_session_timeout = '21min';" \
  "SELECT pg_export_snapshot(), to_char(transaction_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"');" >&"$snapshot_in"
IFS='|' read -rt 45 -u "$snapshot_out" snapshot backup_utc
[[ "$snapshot" =~ ^[0-9A-F]+-[0-9A-F]+-[0-9]+$ && "$backup_utc" =~ ^[0-9]{4}(-[0-9]{2}){2}T[0-9]{2}(:[0-9]{2}){2}Z$ ]]
{
  printf "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET TRANSACTION SNAPSHOT '%s';\nSET LOCAL statement_timeout = '4min';\n" "$snapshot"
  cat "$control/verify-retail-backup.sql"
  printf '\nCOMMIT;\n'
} | source_client 5m psql -XwqAt -v ON_ERROR_STOP=1 > "$scratch/source.manifest"
verify_manifest "$scratch/source.manifest"
source_client 15m pg_dump -w --snapshot="$snapshot" --schema=tapora --schema=auth --format=custom < /dev/null |
  timeout --kill-after=5s 15m age -r "$AGE_RECIPIENT" -o "$scratch/backup.dump.age"
printf 'COMMIT;\n\\q\n' >&"$snapshot_in"
exec {snapshot_in}>&- {snapshot_out}<&-
wait "$snapshot_pid"
unset PGPASSWORD
timeout 120s age -r "$AGE_RECIPIENT" -o "$scratch/manifest.age" "$scratch/source.manifest"
digest=$(sha256sum "$scratch/backup.dump.age")
digest=${digest%% *}

stage='private storage round trip'
prefix="tapora/retail/$RELEASE_SHA/${backup_utc//:/}-$tag"
dump_version=$(store_backup_object "$scratch/backup.dump.age" "$prefix/database.dump.age" "$scratch/stored.dump.age")
manifest_version=$(store_backup_object "$scratch/manifest.age" "$prefix/source.manifest.age" "$scratch/stored.manifest.age")
rm -- "$scratch"/backup.dump.age "$scratch"/manifest.age
printf '%s  %s\n' "$digest" "$scratch/stored.dump.age" | sha256sum --check --status
timeout 15m age -d -i "$scratch/identity" -o "$scratch/restore.dump" "$scratch/stored.dump.age"
timeout 120s age -d -i "$scratch/identity" -o "$scratch/stored.manifest" "$scratch/stored.manifest.age"
cmp -s "$scratch/source.manifest" "$scratch/stored.manifest"
unset b2_token b2_api b2_download
rm -- "$scratch"/stored.dump.age "$scratch"/stored.manifest.age "$scratch"/identity

stage='archive contents and isolated PostgreSQL restore'
timeout 45s docker run --rm -i --pull=never --log-driver none --network none \
  --label "org.tapora.backup=$tag" "$POSTGRES_IMAGE" pg_restore --list \
  < "$scratch/restore.dump" > "$scratch/archive.contents"
for table in 'tapora _prisma_migrations' 'tapora Receipt' 'tapora ReceiptItem' \
             'auth users' 'auth identities' 'auth sessions' 'auth mfa_factors' 'auth mfa_challenges'; do
  grep -Fq "TABLE DATA $table " "$scratch/archive.contents"
done
export POSTGRES_PASSWORD
POSTGRES_PASSWORD=$(openssl rand -hex 32)
timeout 40s docker run -d --pull=never --log-driver none --name "$local_pg" \
  --label "org.tapora.backup=$tag" --network none \
  --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=6g -e POSTGRES_PASSWORD "$POSTGRES_IMAGE"
wait_for() {
  local i
  for ((i=0; i<35; i++)); do
    if timeout 4s "$@"; then return 0; fi
    sleep 1
  done
  return 1
}
wait_for docker exec "$local_pg" pg_isready -h 127.0.0.1 -U postgres
pg() {
  timeout --kill-after=5s 5m docker exec -i "$local_pg" psql -XwqAt -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"
}
[[ $(pg -c 'SHOW server_version_num') == 170012 ]]
pg < "$control/windows-retail-restore.sql"
timeout --kill-after=5s 15m docker exec -i "$local_pg" pg_restore -w -U postgres -d postgres \
  --no-owner --no-privileges --exit-on-error --single-transaction < "$scratch/restore.dump"
rm -- "$scratch/restore.dump"
pg < "$control/verify-retail-backup.sql" > "$scratch/restored.manifest"
verify_manifest "$scratch/restored.manifest"
cmp -s "$scratch/source.manifest" "$scratch/restored.manifest"

stage='disposable Auth identity eligibility'
[[ $(pg -v "test_id=$DISPOSABLE_AUTH_ID" <<'SQL'
SELECT count(*) FROM auth.users u WHERE u.id = :'test_id'::uuid AND u.email_confirmed_at IS NOT NULL
  AND u.is_super_admin IS NOT TRUE AND u.role = 'authenticated'
  AND EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = u.id AND i.provider = 'email')
  AND NOT EXISTS (SELECT 1 FROM tapora."User" t WHERE t.id = u.id AND t."isAdmin")
  AND NOT EXISTS (SELECT 1 FROM tapora."StaffMembership" t WHERE t."userId" = u.id)
  AND NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = u.id);
SQL
) == 1 ]]
stage='isolated GoTrue startup'
export GOTRUE_DB_DATABASE_URL="postgresql://postgres:$POSTGRES_PASSWORD@127.0.0.1:5432/postgres?search_path=auth,public,extensions"
export GOTRUE_JWT_SECRET
GOTRUE_JWT_SECRET=$(openssl rand -hex 32)
unset POSTGRES_PASSWORD
timeout 40s docker run -d --pull=never --log-driver none --name "$local_auth" \
  --label "org.tapora.backup=$tag" --network "container:$local_pg" --tmpfs /tmp:rw,nosuid,nodev,noexec \
  -e GOTRUE_DB_DATABASE_URL -e GOTRUE_JWT_SECRET -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role \
  -e GOTRUE_API_HOST=127.0.0.1 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL=http://127.0.0.1:9999 \
  -e GOTRUE_SITE_URL=http://127.0.0.1:9999 -e GOTRUE_DB_DRIVER=postgres -e GOTRUE_DB_NAMESPACE=auth \
  -e GOTRUE_DISABLE_SIGNUP=true -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true \
  "$GOTRUE_IMAGE"
unset GOTRUE_JWT_SECRET GOTRUE_DB_DATABASE_URL
wait_for docker exec "$local_auth" wget -q --spider http://127.0.0.1:9999/health

stage='disposable login on isolated GoTrue'
jq -n '{email:env.DISPOSABLE_AUTH_EMAIL,password:env.DISPOSABLE_AUTH_PASSWORD}' |
  timeout 30s docker exec -i "$local_auth" sh -ec '
    umask 077
    body=$(mktemp)
    trap "rm -f -- $body" EXIT
    cat > "$body"
    wget -q -O - --header="Content-Type: application/json" --post-file="$body" "http://127.0.0.1:9999/token?grant_type=password"
  ' > "$scratch/session.json"
unset DISPOSABLE_AUTH_EMAIL DISPOSABLE_AUTH_PASSWORD
jq -e --arg id "$DISPOSABLE_AUTH_ID" '.user.id == $id' "$scratch/session.json"
stage='isolated GoTrue authenticated UUID lookup'
jq -er '.access_token | select(test("^[A-Za-z0-9._-]+$"))' "$scratch/session.json" |
  timeout 30s docker exec -i "$local_auth" sh -ec '
    IFS= read -r token
    exec wget -q -O - --header="Authorization: Bearer $token" http://127.0.0.1:9999/user
  ' | jq -e --arg id "$DISPOSABLE_AUTH_ID" '.id == $id'

stage='cleanup and freshness'
timeout 30s docker rm -fv "$local_auth" "$local_pg"
[[ -z $(timeout 20s docker ps -aq --filter "label=org.tapora.backup=$tag") ]]
tag=
rm -rf -- "$scratch"
scratch=
# Only sanitized metadata may leave this process, after the complete verification.
if [[ "$mode" == synthetic ]]; then
  echo 'PASS synthetic shared snapshot, encryption, stored bytes, full restore and authenticated UUID.' >&3
else
  [[ "$dump_version" =~ ^[a-zA-Z0-9._+=/-]+$ && "$manifest_version" =~ ^[a-zA-Z0-9._+=/-]+$ ]]
  export BACKUP_ATTESTATION="$RELEASE_SHA|$backup_utc|$digest"
  node "$control/check-retail-backup.mjs"
  {
    printf '### Retail backup verified\n\n'
    printf 'Read-only shared snapshot, migration history, full manifest, storage download and isolated GoTrue login passed.\n\n'
    printf 'Private B2 prefix: `%s`\n\n' "$prefix"
    printf 'Database object version: `%s`\n\nManifest object version: `%s`\n\n' "$dump_version" "$manifest_version"
    printf 'Copy this value only after reviewing custody and verification evidence:\n\n```\n%s\n```\n' "$BACKUP_ATTESTATION"
  } >> "$GITHUB_STEP_SUMMARY"
  echo 'Production backup verification passed. Review the job summary and private backup custody.' >&3
fi
