#!/usr/bin/env bash
set -euo pipefail
control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
release=$(git rev-parse HEAD)
expected=\${RELEASE_SHA:?Set the immutable rehearsal release SHA}
[[ "$release" == "$expected" ]]
sha256sum --check "$control/retail-migrations.sha256"
bash -n "$control/production-migration.sh"
hash=$(printf 'synthetic rehearsal' | sha256sum | cut -d ' ' -f 1)
RELEASE_SHA="$release" BACKUP_ATTESTATION="$release|$(date -u '+%Y-%m-%dT%H:%M:%SZ')|$hash" \
  node "$control/check-retail-backup.mjs"
for invalid in '' "$release|2000-01-01T12:00:00Z|$hash" "${hash:0:40}|$(date -u '+%Y-%m-%dT%H:%M:%SZ')|$hash"; do
  if RELEASE_SHA="$release" BACKUP_ATTESTATION="$invalid" node "$control/check-retail-backup.mjs"; then
    echo 'Backup gate incorrectly accepted missing, stale or wrong-release evidence.' >&2
    exit 1
  fi
done

npm ci
root="retail-postgres-${GITHUB_RUN_ID:-$$}"
scratch=$(mktemp -d)
trap 'docker rm -f "$root" >/dev/null 2>&1 || true; rm -rf -- "$scratch"' EXIT
docker run --name "$root" --rm -d -p 127.0.0.1::5432 \
  -e POSTGRES_PASSWORD=synthetic -e POSTGRES_DB=retail postgres:17.12-alpine >/dev/null
for attempt in {1..30}; do
  if docker exec "$root" pg_isready -h 127.0.0.1 -U postgres -d retail >/dev/null; then break; fi
  sleep 1
done
pg() {
  docker exec -i "$root" psql -XwqAt -U postgres -d "$1" -v ON_ERROR_STOP=1 "${@:2}"
}
port=$(docker port "$root" 5432 | sed -nE 's/^127\.0\.0\.1:([0-9]+)$/\1/p')
[[ "$port" =~ ^[0-9]+$ ]]
pg retail <<'SQL'
CREATE ROLE tapora_migration LOGIN PASSWORD 'synthetic_migration';
CREATE ROLE tapora_runtime LOGIN;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
GRANT CREATE ON DATABASE retail TO tapora_migration;
CREATE SCHEMA tapora AUTHORIZATION tapora_migration;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE TABLE auth.identities (user_id uuid NOT NULL REFERENCES auth.users(id));
CREATE TABLE auth.sessions (user_id uuid NOT NULL REFERENCES auth.users(id));
CREATE TABLE auth.mfa_factors (user_id uuid NOT NULL REFERENCES auth.users(id));
CREATE TABLE auth.mfa_challenges (id uuid PRIMARY KEY);
INSERT INTO auth.users VALUES ('10000000-0000-4000-8000-000000000001');
INSERT INTO auth.identities SELECT id FROM auth.users;
SQL
export DATABASE_URL="postgresql://tapora_migration:synthetic_migration@127.0.0.1:$port/retail?schema=tapora"
unset MIGRATION_DATABASE_URL
for migration in server/prisma/migrations/20261206*; do mv "$migration" "$scratch/"; done
npm run db:migrate
pg retail <<'SQL'
REVOKE CREATE ON DATABASE retail FROM tapora_migration;
GRANT USAGE ON SCHEMA tapora TO tapora_runtime;
GRANT SELECT ON tapora."PilotReadiness", tapora."Receipt", tapora."CashbackSettlement" TO tapora_runtime;
INSERT INTO tapora."User" (id) SELECT id FROM auth.users;
INSERT INTO tapora."Merchant" (id, name)
  VALUES ('10000000-0000-4000-8000-000000000002', 'Synthetic shop');
INSERT INTO tapora."Store" (id, "merchantId", name)
  VALUES ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', 'Branch');
INSERT INTO tapora."Terminal" (id, "merchantId", "storeId", name)
  VALUES ('10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000002',
          '10000000-0000-4000-8000-000000000003', 'Lane');
INSERT INTO tapora."Receipt" (id, "merchantId", "terminalId", "externalSaleId", "idempotencyKey", "requestHash",
                              "totalTiyin", "occurredAt", "claimedById", "claimedAt")
  VALUES ('10000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002',
          '10000000-0000-4000-8000-000000000004', 'test-sale', 'test-key', repeat('a', 64), 500, now(),
          '10000000-0000-4000-8000-000000000001', now());
INSERT INTO tapora."ReceiptItem" ("receiptId", "merchantId", position, name, quantity, "unitPriceTiyin", "lineTotalTiyin")
  VALUES ('10000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', 0, 'Test', 1, 500, 500);
SQL
{ echo 'SET ROLE tapora_migration;'; cat "$control/verify-production-baseline.sql"; } | pg retail

npm exec --no -- prisma migrate diff --from-config-datasource --to-schema ../baseline/server/prisma/schema.prisma --exit-code
pg retail < "$control/verify-retail-backup.sql" > "$scratch/source.txt"
docker exec "$root" pg_dump -U postgres -d retail -Fc --schema=tapora --schema=auth > "$scratch/fixture.dump"
pg retail -c 'CREATE DATABASE retail_restore'
docker exec -i "$root" pg_restore -U postgres -d retail_restore -w --no-owner --no-privileges \
  --exit-on-error --single-transaction < "$scratch/fixture.dump"
pg retail_restore < "$control/verify-retail-backup.sql" > "$scratch/restore.txt"
cmp "$scratch/source.txt" "$scratch/restore.txt"
grep -Fxq 'owned_receipts|1' "$scratch/restore.txt"
grep -Fxq 'owned_receipts_without_auth_user|0' "$scratch/restore.txt"
echo 'Synthetic pre-retail backup restored with identical Auth and application manifest.'

mv "$scratch"/20261206* server/prisma/migrations/
rc=0
npm exec --no -- prisma migrate status > "$scratch/status.log" 2>&1 || rc=$?
[[ "$rc" == 1 ]]
predicted=$(sed -nE 's/^[[:space:]]*([0-9]{14}_[a-z0-9_]+)[[:space:]]*$/\1/p' "$scratch/status.log")
[[ "$predicted" == $'20261206000000_retail_handoffs\n20261206010000_retail_onboarding' ]]
echo 'Native Prisma confirmed exactly two pending retail migrations.'
npm run db:migrate
pg retail -v runtime_role=tapora_runtime < infra/postgres/runtime-grants.sql
pg retail < "$control/verify-production-migration.sql"
pg retail < infra/postgres/verify-retail-migration.sql
npm exec --no -- prisma migrate diff --from-config-datasource --to-schema server/prisma/schema.prisma --exit-code
echo 'Verified restored baseline, six native migrations, zero drift and restricted retail grants.'
