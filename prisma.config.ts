import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { defineConfig } from 'prisma/config';

if (existsSync('.env')) loadEnvFile();

const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (migrationUrl) {
  const message = 'MIGRATION_DATABASE_URL requires a direct or session PostgreSQL URL with schema=tapora, sslmode=require and sslaccept=strict.';
  let url: URL;
  try {
    url = new URL(migrationUrl);
  } catch {
    throw new Error(message);
  }
  const only = (key: string, value: string) => {
    const values = url.searchParams.getAll(key);
    return values.length === 1 && values[0] === value;
  };
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !only('schema', 'tapora') || !only('sslmode', 'require') ||
      !only('sslaccept', 'strict') || url.searchParams.has('pgbouncer') ||
      (url.hostname.endsWith('.pooler.supabase.com') && url.port !== '5432')) {
    throw new Error(message);
  }
}

export default defineConfig({
  schema: 'server/prisma/schema.prisma',
  migrations: { path: 'server/prisma/migrations' },
  datasource: { url: migrationUrl || process.env.DATABASE_URL },
});
