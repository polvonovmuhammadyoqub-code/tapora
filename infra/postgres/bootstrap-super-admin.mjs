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
const approvedAccount = { id: target, emailDigest };

export async function verifyBootstrapAuth(token, {
  request = fetch, clock = Date.now, expected = approvedAccount,
} = {}) {
  if (typeof token !== 'string' || token.length > 8_192 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
    return 'Use a fresh Supabase access token from the verified AAL2 session.';
  }

  let claims;
  try {
    claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return 'Use a fresh Supabase access token from the verified AAL2 session.';
  }
  if (!Number.isSafeInteger(claims?.exp)) {
    return 'The supplied credential has no valid Supabase access-token expiry.';
  }
  // An unverified claim can reject a token early, but only Supabase can accept it.
  if (claims.exp <= Math.floor(clock() / 1000)) {
    return 'The AAL2 access token expired before verification. Save a fresh token immediately before reviewer approval.';
  }

  const configResponse = await request('https://tapora-pilot.onrender.com/api/v1/config', {
    redirect: 'error', signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!configResponse?.ok) return 'Could not read the Tapora Auth configuration.';
  const config = await configResponse.json().catch(() => null);
  if (typeof config?.supabaseUrl !== 'string' || config.supabaseUrl.replace(/\/$/, '') !== authOrigin ||
      typeof config.supabasePublishableKey !== 'string' || !config.supabasePublishableKey.trim()) {
    return 'Tapora did not return the expected Supabase project and publishable key.';
  }

  const response = await request(authOrigin + '/auth/v1/user', {
    headers: { apikey: config.supabasePublishableKey, Authorization: 'Bearer ' + token },
    redirect: 'error', signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (response?.status === 401 || response?.status === 403) {
    return 'The expected Supabase project rejected the session. Sign in and verify MFA again.';
  }
  if (!response?.ok) return 'Supabase Auth verification was unavailable.';
  const user = await response.json().catch(() => null);
  const email = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
  const digest = createHash('sha256').update(email).digest('hex');
  if (user?.id !== expected.id || claims.sub !== expected.id || digest !== expected.emailDigest) {
    return 'The session does not belong to the approved account.';
  }
  if (user.is_anonymous || !user.email_confirmed_at ||
      (user.banned_until && !(Date.parse(user.banned_until) <= clock()))) {
    return 'The approved account must have a verified email and be active.';
  }
  if (claims.aal !== 'aal2') return 'Complete the authenticator challenge and use the updated AAL2 access token.';
  if (!Array.isArray(user.factors) ||
      !user.factors.some((factor) => factor?.factor_type === 'totp' && factor.status === 'verified')) {
    return 'Supabase did not return a verified TOTP factor for the approved account.';
  }
  return null;
}

function grant({ password, ca, temp }) {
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

if (import.meta.main) {
  const {
    TAPORA_MIGRATION_PASSWORD: password,
    TAPORA_BOOTSTRAP_AAL2_TOKEN: token,
    CA_PATH: ca,
    RUNNER_TEMP: temp,
  } = process.env;
  delete process.env.TAPORA_MIGRATION_PASSWORD;
  delete process.env.TAPORA_BOOTSTRAP_AAL2_TOKEN;

  if (!password || /[\r\n]/.test(password) || !token || !ca || !temp) {
    console.error('Required protected bootstrap credentials or TLS configuration are missing or invalid.');
    process.exitCode = 1;
  } else {
    const failure = await verifyBootstrapAuth(token).catch(() => 'Could not verify the Supabase session.');
    if (failure) {
      console.error('Auth preflight failed. ' + failure);
      process.exitCode = 1;
    } else {
      try {
        if (grant({ password, ca, temp }) !== 'super_admin_grant_verified') {
          throw new Error('Missing database confirmation');
        }
        console.log('Verified: one unsuspended Tapora user was granted Super Admin.');
      } catch {
        console.error('Database grant was not confirmed. Review TLS, table permissions, and target status with the production owner.');
        process.exitCode = 1;
      }
    }
  }
}
