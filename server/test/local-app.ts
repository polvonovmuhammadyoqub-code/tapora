import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import type { Config } from '../src/config.js';
import { createDatabase } from '../src/db.js';

export function localApp(config: Config) {
  const runtimeUrl = process.env.TAPORA_TEST_RUNTIME_DATABASE_URL;
  if (runtimeUrl) {
    const url = new URL(runtimeUrl);
    const fixture = new URL(config.DATABASE_URL);
    assert.ok(
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      url.port === fixture.port && url.pathname === fixture.pathname,
      'The runtime test role must use the same local fixture database.',
    );
  }
  const app = createApp({ ...config, NODE_ENV: 'test', DATABASE_URL: runtimeUrl ?? config.DATABASE_URL });
  const db = runtimeUrl ? createDatabase(config.DATABASE_URL) : app.db;
  return {
    server: app.server, db, runtimeDb: app.db,
    async close() {
      await app.io.close();
      await app.db.$disconnect();
      if (db !== app.db) await db.$disconnect();
    },
  };
}
