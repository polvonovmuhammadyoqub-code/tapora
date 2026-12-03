import { createHmac, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function localEnv() {
  const dbPassword = randomBytes(24).toString('hex');
  const jwtSecret = randomBytes(48).toString('hex');
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const authKey = (role) => {
    const header = encode({ alg: 'HS256', typ: 'JWT' });
    const payload = encode({ role, iss: 'supabase', exp: Math.floor(Date.now() / 1000) + 31_536_000 });
    const signature = createHmac('sha256', jwtSecret).update(`${header}.${payload}`).digest('base64url');
    return `${header}.${payload}.${signature}`;
  };

  return {
    DATABASE_URL: `postgresql://tapora:${dbPassword}@127.0.0.1:54329/tapora?schema=tapora`,
    POSTGRES_PASSWORD: dbPassword,
    SUPABASE_URL: 'http://localhost:54321',
    SUPABASE_PUBLISHABLE_KEY: authKey('anon'),
    APP_ORIGIN: 'http://localhost:3000',
    PORT: '3000',
    TRUST_PROXY_HOPS: '0',
    AUTH_JWT_SECRET: jwtSecret,
    LOCAL_AUTH_ADMIN_KEY: authKey('service_role'),
    LOCAL_DEMO_PASSWORD: randomBytes(18).toString('base64url'),
    LOCAL_TERMINAL_KEY: `tpr_${randomBytes(32).toString('base64url')}`,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const contents = Object.entries(localEnv()).map(([key, value]) => `${key}=${value}\n`).join('');
  try {
    writeFileSync(new URL('../.env', import.meta.url), contents, { flag: 'wx', mode: 0o600 });
    console.log('Created .env for the local Compose stack.');
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.log('Keeping the existing .env.');
  }
}
