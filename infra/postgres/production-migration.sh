#!/usr/bin/env bash
set -euo pipefail

operation=${1:?}
[[ "$operation" == status || "$operation" == apply ]]
: "${TAPORA_MIGRATION_PASSWORD:?}" "${CA_PATH:?}" "${RUNNER_TEMP:?}"
control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
umask 077
scratch=$(mktemp -d "$RUNNER_TEMP/tapora-migration.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT

export PGHOST=aws-1-eu-central-1.pooler.supabase.com PGPORT=5432 PGDATABASE=postgres
export PGUSER=tapora_migration.jqbrttxqchesgomfhtwp PGCONNECT_TIMEOUT=15
export PGSSLMODE=verify-full PGSSLROOTCERT="$CA_PATH"
export PGPASSWORD="$TAPORA_MIGRATION_PASSWORD"

export MIGRATION_DATABASE_URL
MIGRATION_DATABASE_URL=$(node --input-type=module - <<'JS'
const env = process.env;
const url = new URL(`postgresql://${env.PGHOST}:${env.PGPORT}/${env.PGDATABASE}`);
url.username = env.PGUSER;
url.password = encodeURIComponent(env.TAPORA_MIGRATION_PASSWORD);
url.search = new URLSearchParams({
  schema: 'tapora', sslmode: 'require', sslaccept: 'strict', sslcert: env.CA_PATH, connect_timeout: '20',
});
process.stdout.write(url.href);
JS
)
printf '::add-mask::%s\n' "$MIGRATION_DATABASE_URL"
unset TAPORA_MIGRATION_PASSWORD

pg() {
  if ! timeout 60s psql -XwqAt -v ON_ERROR_STOP=1 "$@" 2>"$scratch/psql.err"; then
    # SQL and connection diagnostics may contain identifiers or credentials.
    echo 'PostgreSQL command failed or timed out. Raw diagnostics suppressed.' >&2
    return 1
  fi
}

prisma() {
  local output="$scratch/prisma.log" rc=0
  timeout 100s npm exec --no -- prisma "$@" >"$output" 2>&1 || rc=$?
  if (( rc != 0 )); then
    grep -oE '\bP[0-9]{4}\b' "$output" | sort -u || true
  fi
  return "$rc"
}

history() {
  local expected=$1 file name checksum
  local -a migrations=(server/prisma/migrations/*/migration.sql)
  [[ "${#migrations[@]}" == 4 ]]
  for (( index=0; index<expected; index++ )); do
    file=${migrations[index]}
    name=$(basename "$(dirname "$file")")
    checksum=$(sha256sum "$file" | cut -d ' ' -f 1)
    printf '%s|%s\n' "$name" "$checksum"
  done
}

read_history() {
  pg -c 'SELECT migration_name, checksum FROM tapora."_prisma_migrations"
         WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL AND applied_steps_count = 1 ORDER BY migration_name'
}

check_history() {
  local count=$1 total expected observed
  total=$(pg -c 'SELECT count(*) FROM tapora."_prisma_migrations"') || return 1
  [[ "$total" == "$count" ]] || return 1
  expected=$(history "$count") || return 1
  observed=$(read_history) || return 1
  [[ "$expected" == "$observed" ]]
}

connection_check=$(pg -c 'SELECT current_user, current_setting('"'"'server_version_num'"'"')::int / 10000, (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid())') || { echo 'Database preflight query failed.' >&2; exit 1; }
if [[ "$connection_check" != 'tapora_migration|17|t' ]]; then
  echo 'Database identity, version or backend TLS check did not match expected values.' >&2
  IFS='|' read -r role version tls <<< "$connection_check"
  [[ "$role" == tapora_migration ]] && echo 'Role check passed.' || echo 'Role check failed.'
  [[ "$version" == 17 ]] && echo 'Version check passed.' || echo 'Version check failed.'
  [[ "$tls" == t ]] && echo 'Backend TLS check passed.' || echo 'Backend TLS check failed.'
  exit 1
fi
echo 'Connected with psql as tapora_migration using hostname-verified TLS.'
if check_history 3; then
  echo 'Exactly migration 20261204000000_telegram_auth_notifications is pending in the live ledger.'
  rc=0
  prisma migrate status || rc=$?
  if [[ "$rc" != 1 ]] || ! grep -q '20261204000000_telegram_auth_notifications' "$scratch/prisma.log" ||
    ! grep -q 'have not yet been applied' "$scratch/prisma.log" || grep -qE '\bP[0-9]{4}\b|^Error:' "$scratch/prisma.log"; then
    echo 'Native Prisma did not confirm the expected pending migration.'
    exit 1
  fi
  echo 'Native Prisma confirmed the expected pending migration.'
  if [[ "$operation" == status ]]; then exit 0; fi
  prisma migrate deploy
elif [[ "$operation" == apply ]] && check_history 4; then
  echo 'The fourth migration is already recorded correctly. Continuing with grants and checks.'
else
  echo 'Unexpected migration history. No changes applied.'
  exit 1
fi

check_history 4
prisma migrate status
prisma migrate diff --from-config-datasource --to-schema server/prisma/schema.prisma --exit-code
pg -v runtime_role=tapora_runtime -f infra/postgres/runtime-grants.sql >/dev/null
pg -f "$control/verify-production-migration.sql" >/dev/null
echo 'Production migration history, schema drift, tables, indexes, constraints and runtime grants verified.'
