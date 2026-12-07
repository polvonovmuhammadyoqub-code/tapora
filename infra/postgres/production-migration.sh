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
export PGSSLMODE=verify-full PGSSLROOTCERT="$CA_PATH" PGGSSENCMODE=disable PGSSLMINPROTOCOLVERSION=TLSv1.2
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
  local -a options=()
  if [[ "$operation" == status ]]; then options=(-c 'SET default_transaction_read_only = on'); fi
  if ! timeout 60s psql -XwqAt -v ON_ERROR_STOP=1 "${options[@]}" "$@" 2>"$scratch/psql.err"; then
    # SQL and connection diagnostics may contain identifiers or credentials.
    echo 'PostgreSQL query or privilege verification failed or timed out. Raw diagnostics suppressed.' >&2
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

manifest="$control/retail-migrations.sha256"
pending=(20261206000000_retail_handoffs 20261206010000_retail_onboarding)
shopt -s nullglob
migration_files=(server/prisma/migrations/*/migration.sql)
if [[ "${#migration_files[@]}" != 6 ]] || ! sha256sum --check --status "$manifest"; then
  echo 'Pinned migration files did not match the six-entry retail manifest.' >&2
  exit 1
fi

expected_history=$(awk '{ split($2, path, "/"); print path[4] "|" $1 }' "$manifest")
observed_history() {
  pg -c 'SELECT migration_name, checksum, finished_at IS NOT NULL AND rolled_back_at IS NULL AND applied_steps_count = 1
         FROM tapora."_prisma_migrations" ORDER BY migration_name'
}
with_completed_flag() {
  sed 's/$/|t/'
}

connection_check=$(pg -f "$control/verify-production-connection.sql") || {
  echo 'Database preflight query failed.' >&2
  exit 1
}
IFS='|' read -r role major upstream_tls <<< "$connection_check"
if [[ "$role" != tapora_migration || "$major" != 17 ]]; then
  echo 'Database role or PostgreSQL major version did not match the production configuration.' >&2
  exit 1
fi
echo 'Migration role and PostgreSQL 17 verified. libpq required TLS with certificate and hostname verification.'
case "$upstream_tls" in
  TLSv1.2|TLSv1.3)
    echo "PostgreSQL confirmed $upstream_tls on the Supavisor-to-database connection."
    ;;
  unencrypted)
    echo 'PostgreSQL reported an unencrypted Supavisor backend. Check SSL enforcement for the Supabase project before retrying.' >&2
    exit 1
    ;;
  *)
    echo 'PostgreSQL could not confirm the required backend TLS protocol. Migration operations are blocked.' >&2
    exit 1
    ;;
esac
observed=$(observed_history)
baseline=$(head -n 4 <<< "$expected_history" | with_completed_flag)
complete=$(with_completed_flag <<< "$expected_history")
if [[ "$observed" == "$baseline" ]]; then
  pg -f "$control/verify-production-baseline.sql" >/dev/null
  prisma migrate diff --from-config-datasource --to-schema ../baseline/server/prisma/schema.prisma --exit-code
  echo 'Four baseline migration checksums, private schema, runtime restrictions and zero baseline drift verified.'
  rc=0
  prisma migrate status || rc=$?
  reported_pending=$(sed -nE 's/^[[:space:]]*([0-9]{14}_[a-z0-9_]+)[[:space:]]*$/\1/p' "$scratch/prisma.log")
  if [[ "$rc" != 1 || "$reported_pending" != "$(printf '%s\n' "${pending[@]}")" ]] ||
     ! grep -qi 'have not yet been applied' "$scratch/prisma.log" ||
     grep -qE '\bP[0-9]{4}\b|^Error:' "$scratch/prisma.log"; then
    echo 'Native Prisma did not confirm exactly the two reviewed pending retail migrations.' >&2
    exit 1
  fi
  printf 'Native Prisma confirmed pending migration: %s\n' "${pending[@]}"
  if [[ "$operation" == status ]]; then exit 0; fi
  prisma migrate deploy
elif [[ "$observed" == "$complete" ]]; then
  echo 'All six reviewed migrations are recorded. Checking current schema and grants.'
else
  echo 'Unexpected, partial or failed migration history. Stop and review the live ledger before proceeding.' >&2
  exit 1
fi

[[ "$(observed_history)" == "$complete" ]]
prisma migrate status
prisma migrate diff --from-config-datasource --to-schema server/prisma/schema.prisma --exit-code
if [[ "$operation" == apply ]]; then
  pg -v runtime_role=tapora_runtime -f infra/postgres/runtime-grants.sql >/dev/null
fi
pg -f "$control/verify-production-migration.sql" >/dev/null
pg -f infra/postgres/verify-retail-migration.sql >/dev/null
echo 'Verified six migration checksums, zero schema drift, readiness, and Telegram and retail runtime privileges.'
