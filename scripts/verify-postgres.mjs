import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.status !== 0) throw new Error(`${command} failed during PostgreSQL compatibility verification.`);
  return result.stdout?.trim();
}

const compose = (args, options) => run('docker', ['compose', ...args], options);
const capture = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] };
const pg = (args, options) => compose(['exec', '-T', 'postgres', 'psql', '-X', '-U', 'tapora', '-d', 'tapora',
  '-v', 'ON_ERROR_STOP=1', ...args], options);
const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);
const owner = new URL(process.env.DATABASE_URL ?? 'about:blank');
const auth = new URL(process.env.SUPABASE_URL ?? 'about:blank');
assert.ok(loopback.has(owner.hostname) && owner.username === 'tapora' && owner.pathname === '/tapora' &&
  loopback.has(auth.hostname) && process.env.LOCAL_AUTH_ADMIN_KEY, 'Use a synthetic local Compose stack.');

const servicePort = (service, port) => {
  const binding = compose(['port', service, String(port)], capture);
  assert.match(binding, /^127\.0\.0\.1:\d+$/);
  return binding.split(':')[1];
};
owner.hostname = 'localhost';
owner.port = servicePort('postgres', 5432);
auth.port = servicePort('auth-gateway', 80);

const version = pg(['-Atc', 'SHOW server_version'], capture);
assert.match(version, /^17\.\d+(\s|$)/);
assert.equal(pg(['-Atc', 'SHOW ssl'], capture), 'off', 'Start with the default local TLS configuration.');
assert.equal(pg(['-Atc', 'SHOW ssl_cert_file'], capture), 'server.crt', 'Use an unmodified synthetic Compose stack.');
console.log(`Verifying PostgreSQL ${version} with an isolated CA and restricted runtime role.`);

const temp = mkdtempSync(join(tmpdir(), 'tapora-pg-tls-'));
const ca = join(temp, 'ca.pem');
const suffix = randomBytes(6).toString('hex');
const database = `tapora_test_${suffix}`;
const migrationRole = `tapora_migrate_${suffix}`;
const runtimeRole = `tapora_runtime_${suffix}`;
const migrationPassword = randomBytes(24).toString('hex');
const runtimePassword = randomBytes(24).toString('hex');
let databaseCreated = false;
const createdRoles = [];
let sslConfigured = false;

try {
  const openssl = (args) => run('openssl', args, { cwd: temp, stdio: 'ignore' });
  openssl(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=TAPORA synthetic compatibility test CA', '-keyout', 'ca.key', '-out', 'ca.pem']);
  openssl(['req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=localhost',
    '-keyout', 'server.key', '-out', 'server.csr']);
  writeFileSync(join(temp, 'server.ext'), 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n');
  openssl(['x509', '-req', '-days', '1', '-in', 'server.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key',
    '-CAcreateserial', '-extfile', 'server.ext', '-out', 'server.crt']);

  for (const file of ['key', 'crt']) {
    compose(['exec', '-T', '-u', 'postgres', 'postgres', 'sh', '-ec',
      'umask 077; cat > "$PGDATA/tapora-ci.$1"', 'sh', file], {
      input: readFileSync(join(temp, `server.${file}`)), stdio: ['pipe', 'ignore', 'inherit'],
    });
  }
  sslConfigured = true;
  pg(['-c', "ALTER SYSTEM SET ssl_cert_file = 'tapora-ci.crt'", '-c', "ALTER SYSTEM SET ssl_key_file = 'tapora-ci.key'",
    '-c', "ALTER SYSTEM SET ssl = 'on'", '-c', 'SELECT pg_reload_conf()'], capture);

  pg(['-c', `CREATE DATABASE "${database}"`], capture);
  databaseCreated = true;
  for (const [role, password] of [[migrationRole, migrationPassword], [runtimeRole, runtimePassword]]) {
    pg([], {
      input: `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${password}';\n`,
      stdio: ['pipe', 'ignore', 'inherit'],
    });
    createdRoles.push(role);
  }
  pg(['-c', `GRANT CONNECT, CREATE ON DATABASE "${database}" TO "${migrationRole}"`,
      '-c', `GRANT CONNECT ON DATABASE "${database}" TO "${runtimeRole}"`], capture);
  owner.pathname = `/${database}`;
  owner.searchParams.set('sslmode', 'verify-full');
  owner.searchParams.set('sslrootcert', ca);
  const migration = new URL(owner);
  migration.username = migrationRole;
  migration.password = migrationPassword;
  migration.searchParams.delete('sslrootcert');
  migration.searchParams.set('sslmode', 'require');
  migration.searchParams.set('sslaccept', 'strict');
  migration.searchParams.set('sslcert', ca);
  const env = {
    ...process.env, DATABASE_URL: owner.href, MIGRATION_DATABASE_URL: migration.href, SUPABASE_URL: auth.origin,
    SUPABASE_PUBLISHABLE_KEY: `sb_publishable_${randomBytes(24).toString('base64url')}`,
  };
  const connectionProbe = readFileSync('infra/postgres/verify-production-connection.sql', 'utf8');
  assert.equal(pg(['-qAtc', connectionProbe], capture), 'tapora|17|unencrypted');
  const encryptedObservation = run('psql', ['-XwqAt', '-v', 'ON_ERROR_STOP=1', '-c', connectionProbe], {
    ...capture,
    env: {
      ...process.env, PGHOST: migration.hostname, PGPORT: migration.port, PGDATABASE: database,
      PGUSER: migrationRole, PGPASSWORD: migrationPassword, PGSSLMODE: 'verify-full',
      PGSSLROOTCERT: ca, PGGSSENCMODE: 'disable', PGSSLMINPROTOCOLVERSION: 'TLSv1.2',
    },
  });
  assert.match(encryptedObservation, new RegExp(`^${migrationRole}\\|17\\|TLSv1\\.[23]$`));
  console.log('Production TLS query distinguished verified TCP TLS from an unencrypted local connection.');

  run('npm', ['run', 'db:migrate'], { env });
  const prisma = (args) => run('npm', ['exec', '--', 'prisma', ...args], { env });
  prisma(['migrate', 'status']);
  prisma(['migrate', 'diff', '--from-config-datasource', '--to-schema', 'server/prisma/schema.prisma', '--exit-code']);

  const mismatched = new URL(migration);
  mismatched.hostname = '127.0.0.1';
  const rejected = spawnSync('npm', ['exec', '--', 'prisma', 'migrate', 'status'], {
    env: { ...env, MIGRATION_DATABASE_URL: mismatched.href }, encoding: 'utf8',
  });
  // Successfully connected to this same listener above with its expected TLS hostname.
  assert.equal(rejected.status, 1, 'Prisma must reject a mismatched TLS hostname.');
  console.log('Prisma migration TLS hostname rejection passed.');

  pg(['-d', database, '-U', migrationRole, '-v', `runtime_role=${runtimeRole}`], {
    input: readFileSync('infra/postgres/runtime-grants.sql'), stdio: ['pipe', 'ignore', 'inherit'],
  });

  const runtime = new URL(owner);
  runtime.username = runtimeRole;
  runtime.password = runtimePassword;
  run('npm', ['run', 'db:seed'], { env });
  run('npm', ['test'], { env: { ...env, TAPORA_TEST_RUNTIME_DATABASE_URL: runtime.href } });
  const browserEnv = {
    ...env, DATABASE_URL: runtime.href, MIGRATION_DATABASE_URL: '', TAPORA_E2E_WEBKIT: '0',
    TAPORA_RECOVERY_FIXTURE_DATABASE_URL: owner.href,
  };
  const telegramEnv = { ...browserEnv, TAPORA_TEST_RUNTIME_DATABASE_URL: runtime.href, DATABASE_URL: owner.href };
  run('npm', ['run', 'test:e2e'], { env: browserEnv });
  run('npm', ['run', 'test:telegram-e2e'], { env: telegramEnv });
  run('npm', ['run', 'test:telegram-e2e'], { env: { ...telegramEnv, TAPORA_TELEGRAM_E2E_DESKTOP: '1' } });
  if (!process.argv.includes('--chromium-only')) {
    run('npm', ['run', 'test:e2e'], { env: { ...browserEnv, TAPORA_E2E_WEBKIT: '1' } });
    run('npm', ['run', 'test:telegram-e2e'], { env: { ...telegramEnv, TAPORA_E2E_WEBKIT: '1' } });
  }
} finally {
  try {
    if (databaseCreated) pg(['-c', `DROP DATABASE "${database}"`], capture);
    for (const role of createdRoles) pg(['-c', `DROP ROLE "${role}"`], capture);
  } finally {
    if (sslConfigured) {
      pg(['-c', 'ALTER SYSTEM RESET ssl', '-c', 'ALTER SYSTEM RESET ssl_cert_file',
        '-c', 'ALTER SYSTEM RESET ssl_key_file', '-c', 'SELECT pg_reload_conf()'], capture);
      compose(['exec', '-T', '-u', 'postgres', 'postgres', 'sh', '-ec',
        'rm -f "$PGDATA/tapora-ci.crt" "$PGDATA/tapora-ci.key"']);
    }
    rmSync(temp, { recursive: true, force: true });
  }
}
