#!/usr/bin/env bash
set -euo pipefail
umask 077
control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$control/cloud-backup-images.env"
[[ ${GITHUB_EVENT_NAME:-} == pull_request && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
scratch=$(mktemp -d "${RUNNER_TEMP:?}/tapora-backup-fixture.XXXXXXXX")
suffix=$(openssl rand -hex 8)
pg_name="tapora-cloud-fixture-pg-$suffix"
auth_name="tapora-cloud-fixture-auth-$suffix"
trap 'docker rm -fv "$auth_name" "$pg_name" >/dev/null 2>&1 || true; rm -rf -- "$scratch"' EXIT

fixture_password=synthetic-db-password
docker run -d --pull=never --log-driver none --name "$pg_name" -p 127.0.0.1::5432 \
  -e POSTGRES_PASSWORD="$fixture_password" "$POSTGRES_IMAGE" >/dev/null
for ((i=0; i<25; i++)); do
  if docker exec "$pg_name" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
port=$(docker port "$pg_name" 5432)
[[ "$port" =~ ^127\.0\.0\.1:([0-9]+)$ ]]
export PGHOST=127.0.0.1 PGPORT="${BASH_REMATCH[1]}" PGDATABASE=postgres PGUSER=postgres PGPASSWORD="$fixture_password"
pg() { docker exec -i "$pg_name" psql -XwqAt -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
pg < "$control/windows-retail-restore.sql"
pg -c 'CREATE SCHEMA auth'
docker run -d --pull=never --log-driver none --name "$auth_name" --network "container:$pg_name" \
  -e GOTRUE_API_HOST=127.0.0.1 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL=http://127.0.0.1:9999 \
  -e GOTRUE_SITE_URL=http://127.0.0.1:9999 -e GOTRUE_DB_DRIVER=postgres -e GOTRUE_DB_NAMESPACE=auth \
  -e "GOTRUE_DB_DATABASE_URL=postgresql://postgres:$fixture_password@127.0.0.1:5432/postgres?search_path=auth,public,extensions" \
  -e GOTRUE_JWT_SECRET=synthetic-gotrue-jwt-signing-key-for-test-only -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated \
  -e GOTRUE_DISABLE_SIGNUP=false -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true \
  "$GOTRUE_IMAGE" >/dev/null
for ((i=0; i<25; i++)); do
  if docker exec "$auth_name" wget -q --spider http://127.0.0.1:9999/health; then break; fi
  sleep 1
done
export DISPOSABLE_AUTH_EMAIL=restore-fixture@tapora.test DISPOSABLE_AUTH_PASSWORD=synthetic-auth-password
export DISPOSABLE_AUTH_ID
DISPOSABLE_AUTH_ID=$(docker exec "$auth_name" wget -q -O - --header='Content-Type: application/json' \
  --post-data='{"email":"restore-fixture@tapora.test","password":"synthetic-auth-password"}' \
  http://127.0.0.1:9999/signup | jq -er '.user.id')
[[ "$DISPOSABLE_AUTH_ID" =~ ^[0-9a-f-]{36}$ ]]
docker rm -fv "$auth_name" >/dev/null

# Deploy the six reviewed migrations recorded in production through native Prisma.
mkdir -p "$scratch/prisma/migrations"
cp server/prisma/schema.prisma "$scratch/prisma/"
awk '{print $2}' "$control/retail-migrations.sha256" | while read -r path; do
  cp -r "$(dirname -- "$path")" "$scratch/prisma/migrations/"
done
cp server/prisma/migrations/migration_lock.toml "$scratch/prisma/migrations/"
cat > "$scratch/prisma.config.ts" <<'CONFIG'
export default {
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL },
}
CONFIG
DATABASE_URL="postgresql://postgres:$fixture_password@127.0.0.1:$PGPORT/postgres?schema=tapora" \
  npm exec --no -- prisma migrate deploy --config "$scratch/prisma.config.ts"
pg <<'SQL'
INSERT INTO tapora."User" (id) SELECT id FROM auth.users;
INSERT INTO tapora."Merchant" (id,name) VALUES ('10000000-0000-4000-8000-000000000002','Synthetic shop');
INSERT INTO tapora."Store" (id,"merchantId",name)
  VALUES ('10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','Synthetic branch');
INSERT INTO tapora."Terminal" (id,"merchantId","storeId",name)
  VALUES ('10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002',
          '10000000-0000-4000-8000-000000000003','Synthetic lane');
INSERT INTO tapora."Receipt" (id,"merchantId","terminalId","externalSaleId","idempotencyKey",
  "requestHash","totalTiyin","occurredAt","claimedById","claimedAt")
  SELECT '10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000004','fixture-sale','fixture-key',repeat('a',64),500,now(),id,now() FROM auth.users;
INSERT INTO tapora."ReceiptItem" ("receiptId","merchantId",position,name,quantity,"unitPriceTiyin","lineTotalTiyin")
  VALUES ('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000002',0,'Fixture',1,500,500);
SQL

mkdir "$scratch/storage" "$scratch/bin"
ln -s "$control/test-cloud-backup-b2.mjs" "$scratch/bin/curl"
chmod u+x "$control/test-cloud-backup-b2.mjs"
export TAPORA_REAL_DOCKER
TAPORA_REAL_DOCKER=$(command -v docker)
export TAPORA_FIXTURE_PG="$pg_name" TAPORA_FIXTURE_MARKER="$scratch/concurrent-write"
cat > "$scratch/bin/docker" <<'WRAPPER'
#!/usr/bin/env bash
set -euo pipefail
if [[ ${TAPORA_TEST_SHARED_SNAPSHOT:-} == 1 && " $* " == *' pg_dump -w --snapshot='* ]]; then
  "$TAPORA_REAL_DOCKER" exec "$TAPORA_FIXTURE_PG" psql -XwqAt -U postgres -d postgres -v ON_ERROR_STOP=1 \
    -c "INSERT INTO tapora.\"Merchant\" (id,name) VALUES ('20000000-0000-4000-8000-000000000001','After snapshot')"
  touch "$TAPORA_FIXTURE_MARKER"
fi
exec "$TAPORA_REAL_DOCKER" "$@"
WRAPPER
chmod u+x "$scratch/bin/docker"
export PATH="$scratch/bin:$PATH" BACKUP_BUCKET=tapora-synthetic-backup BACKUP_BUCKET_ID=1234567890abcdef12345678
export B2_KEY_ID=synthetic-key-id B2_APPLICATION_KEY=synthetic-key
export TAPORA_B2_FIXTURE="$scratch/storage"
export RELEASE_DIRECTORY="$PWD" RELEASE_SHA AGE_IDENTITY AGE_RECIPIENT
RELEASE_SHA=$(git rev-parse HEAD)
age-keygen -o "$scratch/key" 2>/dev/null
AGE_RECIPIENT=$(age-keygen -y "$scratch/key")
AGE_IDENTITY=$(<"$scratch/key")
export GITHUB_STEP_SUMMARY="$scratch/summary"
printf 'synthetic fixture only\n' > "$GITHUB_STEP_SUMMARY"

# The full path is exercised first, with a real persisted Auth account and signed session.
TAPORA_TEST_SHARED_SNAPSHOT=1 bash "$control/cloud-retail-backup.sh" synthetic
[[ -f "$TAPORA_FIXTURE_MARKER" && $(pg -c 'SELECT count(*) FROM tapora."Merchant"') == 2 ]]
[[ $(find "$TAPORA_B2_FIXTURE" -type f -name '*.age' | wc -l) == 2 ]]

expect_failure() {
  local expected=$1
  shift
  if "$@" > "$scratch/failure" 2>&1; then printf 'Expected recovery to fail closed during %s.\n' "$expected" >&2; exit 1; fi
  grep -Fq "$expected" "$scratch/failure"
  if grep -Eq 'Retail backup verified|[a-f0-9]{40}\|[0-9]{4}-' "$scratch/failure"; then exit 1; fi
}
expect_failure 'preparation' bash "$control/cloud-retail-backup.sh" production
pg -c "UPDATE tapora.\"_prisma_migrations\" SET rolled_back_at = now() WHERE migration_name = '20261206010000_retail_onboarding'"
expect_failure 'shared source snapshot, history and encryption' bash "$control/cloud-retail-backup.sh" synthetic
pg -c 'UPDATE tapora."_prisma_migrations" SET rolled_back_at = NULL'
expect_failure 'approved object storage and source TLS' env TAPORA_B2_PUBLIC=1 bash "$control/cloud-retail-backup.sh" synthetic
expect_failure 'approved object storage and source TLS' env TAPORA_B2_ELEVATED=1 bash "$control/cloud-retail-backup.sh" synthetic
expect_failure 'private storage round trip' env TAPORA_B2_WRONG_UPLOAD_HOST=1 bash "$control/cloud-retail-backup.sh" synthetic
expect_failure 'private storage round trip' env TAPORA_B2_UNLOCKED=1 bash "$control/cloud-retail-backup.sh" synthetic
expect_failure 'private storage round trip' env TAPORA_B2_TAMPER=1 bash "$control/cloud-retail-backup.sh" synthetic
expect_failure 'disposable login on isolated GoTrue' env DISPOSABLE_AUTH_PASSWORD=wrong-synthetic-password bash "$control/cloud-retail-backup.sh" synthetic
[[ $(<"$GITHUB_STEP_SUMMARY") == 'synthetic fixture only' ]]
echo 'PASS unapproved production invocation, incomplete migration history, public bucket, elevated key, insufficient retention, corrupt download and incorrect Auth credentials fail without attestation.'
