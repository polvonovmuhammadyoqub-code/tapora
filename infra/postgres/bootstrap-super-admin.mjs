import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const target = '37c0f8d8-3656-4352-84d7-cd6fbed82f72';
// Pin the approved email without placing it in workflow inputs or logs.
const emailDigest = 'c494a230f60ae1ae1c67ede459a02d433602eab3c9204cf9667e8633f1dfd3fc';
const authOrigin = 'https://jqbrttxqchesgomfhtwp.supabase.co';
const pooler = 'aws-1-eu-central-1.pooler.supabase.com';
const dbLogin = 'tapora_migration.jqbrttxqchesgomfhtwp';
const { TAPORA_MIGRATION_PASSWORD: password, TAPORA_BOOTSTRAP_AAL2_TOKEN: token, CA_PATH: ca, RUNNER_TEMP: temp } = process.env;
delete process.env.TAPORA_MIGRATION_PASSWORD;
delete process.env.TAPORA_BOOTSTRAP_AAL2_TOKEN;

async function verifyAuth() {
  const configResponse = await fetch('https://tapora-pilot.onrender.com/api/v1/config', {
    redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  if (!configResponse.ok) return false;
  const config = await configResponse.json();
  if (config.supabaseUrl?.replace(/\/$/, '') !== authOrigin || !config.supabasePublishableKey) return false;

  const response = await fetch(authOrigin + '/auth/v1/user', {
    headers: { apikey: config.supabasePublishableKey, Authorization: 'Bearer ' + token },
    redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return false;
  const user = await response.json();
  // Only inspect claims after the pinned Supabase project accepts the same token.
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  const digest = createHash('sha256').update((user.email ?? '').trim().toLowerCase()).digest('hex');
  return user.id === target && claims.sub === target && claims.aal === 'aal2' &&
    digest === emailDigest && Boolean(user.email_confirmed_at) &&
    (!user.banned_until || Date.parse(user.banned_until) <= Date.now()) &&
    user.factors?.some((factor) => factor.factor_type === 'totp' && factor.status === 'verified');
}

function grant() {
  const folder = mkdtempSync(join(temp, 'tapora-bootstrap-'));
  try {
    const passfile = join(folder, 'pgpass');
    const escaped = password.replace(/[\\:]/g, '\\$&');
    writeFileSync(passfile, `${pooler}:5432:postgres:${dbLogin}:${escaped}\n`, { mode: 0o600 });
    return execFileSync('psql', [
      '-XwqAt', '-v', 'ON_ERROR_STOP=1', '-v', `target_uuid=${target}`,
      '-f', fileURLToPath(new URL('./bootstrap-super-admin.sql', import.meta.url)),
    ], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000,
      env: {
        PATH: process.env.PATH,
        PGHOST: pooler, PGPORT: '5432', PGDATABASE: 'postgres', PGUSER: dbLogin, PGPASSFILE: passfile,
        PGCONNECT_TIMEOUT: '12', PGSSLMODE: 'verify-full', PGSSLROOTCERT: ca,
        PGGSSENCMODE: 'disable', PGSSLMINPROTOCOLVERSION: 'TLSv1.2',
      },
    }).trim();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (!password || /[\r\n]/.test(password) || !token || !ca || !temp) {
  console.error('Required protected bootstrap credentials or TLS configuration are missing or invalid.');
  process.exitCode = 1;
} else if (!await verifyAuth().catch(() => false)) {
  console.error('Auth preflight failed. Verify the intended account, its verified TOTP factor, and its fresh AAL2 session.');
  process.exitCode = 1;
} else {
  try {
    if (grant() !== 'super_admin_grant_verified') throw new Error('Missing database confirmation');
    console.log('Verified: one unsuspended Tapora user was granted Super Admin.');
  } catch {
    console.error('Database grant was not confirmed. Review TLS, table permissions, and target status with the production owner.');
    process.exitCode = 1;
  }
}
