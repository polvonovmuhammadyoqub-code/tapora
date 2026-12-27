import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { createDatabase } from '../src/db.js';
import { readinessError } from '../src/health.js';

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

test('readiness errors return safe categories without including driver messages', () => {
  const privateMessage = 'password and user details can appear here';
  const errors = [
    [{ errorCode: 'P1000', message: privateMessage }, 'database_authentication'],
    [{ code: 'P2010', meta: { driverAdapterError: { cause: { kind: 'TlsConnectionError', reason: privateMessage } } } }, 'database_tls'],
    [{ code: 'P2010', meta: { code: '42501', message: privateMessage } }, 'database_permissions'],
    [{ code: 'P2010', meta: { code: '42P01' } }, 'database_schema_missing'],
    [{ code: 'ECONNREFUSED' }, 'database_connection'],
    [{ code: 'ENOENT' }, 'database_local_file_missing'],
    [new Error(privateMessage), 'database_check_failed'],
  ] as const;
  for (const [error, category] of errors) assert.equal(readinessError(error), category);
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
      const html = { Accept: 'text/html,*/*;q=0.8' };
      const missing = await fetch(base + '/no-such-page', { headers: html });
      assert.equal(missing.status, 404);
      assert.match(missing.headers.get('content-type') ?? '', /^text\/html/);
      assert.equal((await fetch(base + '/privacy', { headers: html })).status, 200);
      for (const path of ['/api/no-such-route', '/assets/no-such-file.js']) {
        const reply = await fetch(base + path, { headers: html });
        assert.equal(reply.status, 404);
        assert.equal((await reply.json()).error.code, 'NOT_FOUND');
      }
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

const runtimeUrl = process.env.TAPORA_TEST_RUNTIME_DATABASE_URL;
if (runtimeUrl) {
  test('PostgreSQL 17 runtime uses TLS and least-privilege grants', async () => {
    const url = new URL(runtimeUrl);
    assert.equal(url.hostname, 'localhost');
    const db = createDatabase(runtimeUrl);
    try {
      const [result] = await db.$queryRaw<Array<{
        postgresql17: boolean; tls: boolean; schemaOwner: boolean;
        publicRoleAccess: boolean; canReadReceipts: boolean; canClaim: boolean;
        canUpdateAudit: boolean; canChangeAdmin: boolean; canCreate: boolean;
        canQueueTelegram: boolean; canReadCashback: boolean; canWriteCashback: boolean;
      }>>`
        SELECT current_setting('server_version_num')::int / 10000 = 17 AS "postgresql17",
               ssl AS tls,
               pg_has_role(current_user, (SELECT nspowner FROM pg_namespace WHERE nspname = 'tapora'), 'USAGE') AS "schemaOwner",
               (has_schema_privilege('anon', 'tapora', 'USAGE') OR has_schema_privilege('authenticated', 'tapora', 'USAGE')) AS "publicRoleAccess",
               has_table_privilege(current_user, 'tapora."Receipt"', 'SELECT') AS "canReadReceipts",
               has_column_privilege(current_user, 'tapora."Receipt"', 'claimedById', 'UPDATE') AS "canClaim",
               has_table_privilege(current_user, 'tapora."AuditLog"', 'UPDATE') AS "canUpdateAudit",
               has_column_privilege(current_user, 'tapora."User"', 'isAdmin', 'UPDATE') AS "canChangeAdmin",
               has_table_privilege(current_user, 'tapora."TelegramNotice"', 'INSERT') AS "canQueueTelegram",
               has_table_privilege(current_user, 'tapora."CashbackSettlement"', 'SELECT') AS "canReadCashback",
               has_table_privilege(current_user, 'tapora."CashbackSettlement"', 'INSERT') AS "canWriteCashback",
               has_schema_privilege(current_user, 'tapora', 'CREATE') AS "canCreate"
        FROM pg_stat_ssl WHERE pid = pg_backend_pid()
      `;
      assert.deepEqual(result, {
        postgresql17: true, tls: true, schemaOwner: false,
        publicRoleAccess: false, canReadReceipts: true, canClaim: true,
        canUpdateAudit: false, canChangeAdmin: false, canCreate: false,
        canQueueTelegram: true, canReadCashback: true, canWriteCashback: false,
      });
    } finally {
      await db.$disconnect();
    }
    // The fixture CA signs only localhost. Both the CA and hostname must match.
    for (const reason of ['hostname', 'ca']) {
      const wrong = new URL(url);
      if (reason === 'hostname') wrong.hostname = '127.0.0.1';
      else wrong.searchParams.delete('sslrootcert');
      const rejected = createDatabase(wrong.href);
      try {
        await assert.rejects(() => rejected.$queryRaw`SELECT 1`, (error: unknown) => {
          if (!(error instanceof Error)) return false;
          return /certificate|hostname|altname|self.signed/i.test(error.message);
        });
      } finally {
        await rejected.$disconnect();
      }
    }
  });
}
