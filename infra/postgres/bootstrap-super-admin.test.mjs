import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { verifyBootstrapAuth } from './bootstrap-super-admin.mjs';

const target = '10000000-0000-4000-8000-000000000001';
const email = 'approved-owner@example.test';
const expected = { id: target, emailDigest: createHash('sha256').update(email).digest('hex') };
const authOrigin = 'https://jqbrttxqchesgomfhtwp.supabase.co';
const configUrl = 'https://tapora-pilot.onrender.com/api/v1/config';
const now = Date.parse('2026-12-11T10:00:00Z');
const tokenFor = (claims = {}) => 'e30.' + Buffer.from(JSON.stringify({
  sub: target, aal: 'aal2', exp: now / 1000 + 600, ...claims,
})).toString('base64url') + '.synthetic_signature';
const activeUser = {
  id: target, email,
  email_confirmed_at: '2026-12-01T00:00:00Z',
  factors: [{ factor_type: 'totp', status: 'verified' }],
};
const expectedConfig = { supabaseUrl: authOrigin, supabasePublishableKey: 'synthetic-publishable-key' };

function fixture({ user = activeUser, config = expectedConfig, authStatus = 200 } = {}) {
  const destinations = [];
  const request = async (url, options) => {
    destinations.push(url);
    assert.equal(options.redirect, 'error');
    if (url === configUrl) {
      assert.equal(options.headers, undefined);
      return Response.json(config);
    }
    assert.equal(url, authOrigin + '/auth/v1/user');
    assert.match(options.headers.Authorization, /^Bearer /);
    return Response.json(user, { status: authStatus });
  };
  return { request, clock: () => now, expected, destinations };
}

test('expired or malformed credentials never reach the network', async () => {
  const io = fixture();
  assert.match(await verifyBootstrapAuth(tokenFor({ exp: now / 1000 - 1 }), io), /expired/);
  assert.match(await verifyBootstrapAuth('invalid', io), /fresh Supabase access token/);
  assert.deepEqual(io.destinations, []);
});

test('only a matching Auth-verified AAL2 account with verified TOTP qualifies', async () => {
  const io = fixture();
  assert.equal(await verifyBootstrapAuth(tokenFor(), io), null);
  assert.deepEqual(io.destinations, [configUrl, authOrigin + '/auth/v1/user']);
  assert.match(await verifyBootstrapAuth(tokenFor({ aal: 'aal1' }), fixture()), /authenticator challenge/);
  assert.match(await verifyBootstrapAuth(tokenFor({ sub: 'other-user' }), fixture()), /approved account/);
  assert.match(await verifyBootstrapAuth(tokenFor(), fixture({ user: { ...activeUser, id: 'other-user' } })), /approved account/);
  assert.match(await verifyBootstrapAuth(tokenFor(), fixture({ user: { ...activeUser, email: 'wrong@example.test' } })), /approved account/);
  assert.match(await verifyBootstrapAuth(tokenFor(), fixture({ user: { ...activeUser, email_confirmed_at: null } })), /verified email/);
  assert.match(await verifyBootstrapAuth(tokenFor(), fixture({ user: { ...activeUser, banned_until: '2027-01-01' } })), /active/);
  assert.match(await verifyBootstrapAuth(tokenFor(), fixture({
    user: { ...activeUser, factors: [{ factor_type: 'totp', status: 'unverified' }] },
  })), /verified TOTP factor/);
});

test('misconfigured projects, rejected sessions and provider outages fail safely', async () => {
  const io = fixture({ config: { ...expectedConfig, supabaseUrl: 'https://other.example' } });
  assert.match(await verifyBootstrapAuth(tokenFor(), io), /expected Supabase project/);
  assert.deepEqual(io.destinations, [configUrl]);
  const rejected = await verifyBootstrapAuth(tokenFor(), fixture({
    authStatus: 401, user: { message: 'synthetic sensitive provider response' },
  }));
  assert.match(rejected, /rejected the session/);
  assert.doesNotMatch(rejected, /sensitive provider response/);
  assert.match(await verifyBootstrapAuth(tokenFor(), fixture({ authStatus: 503 })), /unavailable/);
});
