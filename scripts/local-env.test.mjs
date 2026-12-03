import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localEnv } from './local-env.mjs';

test('local setup generates distinct credentials and keeps admin and public keys separate', () => {
  const env = localEnv();
  const decode = (key) => JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
  assert.equal(decode(env.SUPABASE_PUBLISHABLE_KEY).role, 'anon');
  assert.equal(decode(env.LOCAL_AUTH_ADMIN_KEY).role, 'service_role');
  assert.notEqual(env.AUTH_JWT_SECRET, localEnv().AUTH_JWT_SECRET);
  assert.match(env.LOCAL_TERMINAL_KEY, /^tpr_[A-Za-z0-9_-]{43}$/);
});
