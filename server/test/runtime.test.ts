import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';

const env = {
  NODE_ENV: 'production',
  APP_ORIGIN: 'https://tapora.example',
  SUPABASE_URL: 'https://auth.example',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic',
  DATABASE_URL: 'postgresql://user:placeholder@db.example/test?schema=tapora&sslmode=verify-full',
  TRUST_PROXY_HOPS: '1',
};

test('production configuration accepts a publishable key and verified database TLS', () => {
  assert.equal(readConfig(env).TRUST_PROXY_HOPS, 1);
  assert.throws(() => readConfig({ ...env, APP_ORIGIN: 'http://tapora.example' }), /requires HTTPS/);
  assert.throws(() => readConfig({ ...env, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_placeholder' }), /SUPABASE_PUBLISHABLE_KEY/);
  assert.throws(() => readConfig({ ...env, DATABASE_URL: env.DATABASE_URL.replace('verify-full', 'require') }), /sslmode=verify-full/);
  assert.throws(() => readConfig({ ...env, DATABASE_URL: env.DATABASE_URL + '&sslmode=disable' }), /sslmode=verify-full/);
  assert.throws(() => readConfig({ ...env, NODE_TLS_REJECT_UNAUTHORIZED: '0' }), /TLS verification enabled/);
});

test('liveness survives DB loss and readiness requires the migrated schema', async () => {
  const config = readConfig();
  const unreachable = new URL(config.DATABASE_URL);
  unreachable.hostname = '127.0.0.1';
  unreachable.port = '1';
  for (const healthy of [true, false]) {
    const { server, db, io } = createApp({
      ...config, NODE_ENV: 'test', DATABASE_URL: healthy ? config.DATABASE_URL : unreachable.toString(),
    });
    try {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      const base = `http://127.0.0.1:${address.port}`;
      const liveness = await fetch(base + '/livez');
      assert.equal(liveness.status, 200);
      const readiness = await fetch(base + '/healthz');
      assert.equal(readiness.status, healthy ? 200 : 503);
      assert.equal(readiness.headers.get('cache-control'), 'no-store');
      assert.match(readiness.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);
      assert.deepEqual(await readiness.json(), { status: healthy ? 'ok' : 'unavailable' });
    } finally {
      await io.close();
      await db.$disconnect();
    }
  }
});
