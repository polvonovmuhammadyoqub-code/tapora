import { z } from 'zod';

const origin = z.url().transform((value, context) => {
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol) || value.replace(/\/$/, '') !== parsed.origin) {
    context.addIssue({ code: 'custom', message: 'Provide an HTTP(S) origin without credentials, path or query.' });
    return z.NEVER;
  }
  return parsed.origin;
});

const publishableKey = z.string().min(1).refine((value) => {
  if (value.startsWith('sb_publishable_')) return true;
  const payload = value.split('.')[1];
  if (!payload) return false;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString()).role === 'anon';
  } catch {
    return false;
  }
}, 'Use a Supabase publishable key or a legacy anon key.');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ORIGIN: origin,
  SUPABASE_URL: origin,
  SUPABASE_PUBLISHABLE_KEY: publishableKey,
  DATABASE_URL: z.url().refine((value) => {
    const url = new URL(value);
    return ['postgres:', 'postgresql:'].includes(url.protocol) && url.searchParams.get('schema') === 'tapora';
  }, 'Use PostgreSQL with schema=tapora.'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(2).default(0),
});

export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Check the configuration for ${fields}.`);
  }
  const config = result.data;
  if (config.NODE_ENV === 'production') {
    if (!config.APP_ORIGIN.startsWith('https://') || !config.SUPABASE_URL.startsWith('https://')) {
      throw new Error('Production requires HTTPS for APP_ORIGIN and SUPABASE_URL.');
    }
    const params = new URL(config.DATABASE_URL).searchParams;
    const sslModes = params.getAll('sslmode');
    if (sslModes.length !== 1 || sslModes[0] !== 'verify-full' || params.has('ssl') ||
        env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
      throw new Error('Production requires a PostgreSQL connection with sslmode=verify-full and TLS verification enabled.');
    }
  }
  return config;
}

export type Config = ReturnType<typeof readConfig>;
