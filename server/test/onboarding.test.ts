import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { simulatedSale, type BusinessApplication, type CashierInvitation, type PilotTerminal } from '@tapora/shared';
import { readConfig } from '../src/config.js';
import { digest } from '../src/security.js';
import { testAdmin, testIdentity } from './admin-auth.js';
import { localApp } from './local-app.js';

const config = readConfig();
const password = process.env.LOCAL_DEMO_PASSWORD;
assert.ok(password && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(config.DATABASE_URL).hostname));
const { server, db, close } = localApp(config);
let base: string;
let admin: Awaited<ReturnType<typeof testAdmin>>;
let owner: Awaited<ReturnType<typeof testIdentity>>;
let cashier: Awaited<ReturnType<typeof testIdentity>>;
let stranger: Awaited<ReturnType<typeof testIdentity>>;

before(async () => {
  admin = await testAdmin(config, db, password);
  owner = await testIdentity(config, password);
  cashier = await testIdentity(config, password);
  stranger = await testIdentity(config, password);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}/api/v1`;
});
after(close);

const appPath = '/onboarding/application';
const pilot = '/admin/pilot';
function call(path: string, token: string, method = 'GET', body?: unknown, key?: string) {
  return fetch(base + path, { method, headers: {
    Authorization: `Bearer ${token}`,
    ...(body !== undefined && { 'Content-Type': 'application/json' }),
    ...(key && { 'Idempotency-Key': key }),
  }, ...(body !== undefined && { body: JSON.stringify(body) }) });
}

async function json<T>(response: Response, status = 200) {
  assert.equal(response.status, status, response.status === status ? undefined : await response.text());
  return await response.json() as T;
}

function application() {
  return {
    fullName: 'Test business owner', phone: '+998900000000', businessName: 'Synthetic Pilot Store',
    branchName: 'Test branch', stir: String(randomInt(100_000_000, 1_000_000_000)), details: 'Isolated retail pilot test',
  };
}

test('all admin namespaces reject password-only sessions and regular users', async () => {
  for (const path of ['/admin/audit', pilot + '/stats', pilot + '/applications', '/admin/advanced/comparables']) {
    const blocked = await call(path, admin.token);
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).error.code, 'MFA_REQUIRED');
    assert.equal((await call(path, owner.token)).status, 403);
  }
  assert.equal((await call(pilot + '/stats', admin.mfaToken)).status, 200);
});

test('approval provisions one owner and branch, invitations are scoped, and suspension closes privileged access', async () => {
  assert.equal(await json(await call(appPath, owner.token)), null);
  const input = application();
  const row = await json<BusinessApplication>(await call(appPath, owner.token, 'POST', input), 201);
  assert.equal(row.state, 'PENDING');
  assert.equal((await call(appPath, owner.token, 'POST', input)).status, 409);
  assert.deepEqual((await json<{ memberships: unknown[] }>(await call('/me', owner.token))).memberships, []);
  const reviewPath = `${pilot}/applications/${row.id}/review`;
  assert.equal((await call(reviewPath, owner.token, 'POST', { decision: 'APPROVED' })).status, 403);

  const decisions = await Promise.all([
    call(reviewPath, admin.mfaToken, 'POST', { decision: 'APPROVED' }),
    call(reviewPath, admin.mfaToken, 'POST', { decision: 'APPROVED' }),
  ]);
  assert.deepEqual(decisions.map(({ status }) => status).sort(), [200, 409]);
  const result = await json<BusinessApplication>(decisions.find((reply) => reply.ok)!);
  const merchantId = result.merchantId;
  assert.ok(merchantId);
  const merchant = await db.merchant.findUniqueOrThrow({ where: { id: merchantId },
    include: { stores: true, memberships: true } });
  assert.equal(merchant.stores.length, 1);
  assert.equal(merchant.memberships.length, 1);
  assert.equal(merchant.memberships[0]?.role, 'OWNER');
  const storeId = merchant.stores[0]!.id;
  const terminal = await json<PilotTerminal>(await call(pilot + '/terminals', admin.mfaToken, 'POST', {
    merchantId, storeId, name: 'Synthetic till',
  }), 201);

  const store2 = await json<{ id: string }>(await call(`${pilot}/merchants/${merchantId}/branches`, admin.mfaToken, 'POST', {
    name: 'Unassigned branch',
  }), 201);
  assert.equal((await call(`${pilot}/branches/${store2.id}`, admin.mfaToken, 'PATCH', { name: 'Unassigned branch 2' })).status, 200);

  const invites = `/business/${merchantId}/cashier-invitations`;
  const accept = '/onboarding/staff-invitations/accept';
  const invite = async () => json<CashierInvitation>(await call(invites, owner.token, 'POST', {
    email: cashier.email, storeId,
  }), 201);
  const code = ({ url }: CashierInvitation) => new URLSearchParams(new URL(url).hash.slice(1)).get('invite');
  assert.equal((await call(invites, cashier.token, 'POST', { email: cashier.email, storeId })).status, 404);
  assert.equal((await call(`/business/${merchantId}/cashiers/${cashier.id}`, owner.token, 'PUT',
    { storeId }, randomUUID())).status, 404);
  const expired = await invite();
  await db.staffInvitation.update({ where: { id: expired.id }, data: { expiresAt: new Date(1) } });
  assert.equal((await call(accept, cashier.token, 'POST', { token: code(expired) })).status, 410);

  const active = await invite();
  assert.equal((await call(accept, stranger.token, 'POST', { token: code(active) })).status, 404);
  assert.deepEqual(await json(await call(accept, cashier.token, 'POST', { token: code(active) })), {
    merchantId, storeId, role: 'CASHIER',
  });
  assert.equal((await call(accept, cashier.token, 'POST', { token: code(active) })).status, 410);
  assert.equal((await call(`/business/${merchantId}/branches`, cashier.token)).status, 403);
  assert.deepEqual((await json<PilotTerminal[]>(await call('/terminals', cashier.token))).map((item) => item.id), [terminal.id]);
  assert.equal((await call(`${pilot}/merchants/${merchantId}/staff/${cashier.id}`, owner.token, 'PATCH', { role: 'MANAGER' })).status, 403);

  const outsideBranch = await json<PilotTerminal>(await call(pilot + '/terminals', admin.mfaToken, 'POST', {
    merchantId, storeId: store2.id, name: 'Other branch till',
  }), 201);
  const product = await db.product.create({ data: {
    merchantId, sku: 'PILOT-ACTIVE', name: 'Checkout product', listPriceTiyin: 500n,
  } });
  await db.product.create({ data: {
    merchantId, sku: 'PILOT-INACTIVE', name: 'Disabled product', listPriceTiyin: 700n, active: false,
  } });
  const catalog = '/staff/terminals/' + terminal.id + '/products';
  assert.deepEqual(await json(await call(catalog, cashier.token)), [{
    id: product.id, sku: product.sku, name: product.name, listPriceTiyin: 500,
  }]);
  assert.equal((await call('/staff/terminals/' + outsideBranch.id + '/products', cashier.token)).status, 404);
  assert.equal((await call(catalog, stranger.token)).status, 404);

  const terminalPath = `${pilot}/terminals/${terminal.id}/agent`;
  const first = await json<{ credential: string }>(await call(terminalPath, admin.mfaToken, 'POST'), 201);
  assert.ok(first.credential.startsWith('tpr_'));
  assert.equal((await db.terminal.findUniqueOrThrow({ where: { id: terminal.id } })).credentialHash, digest(first.credential));
  const second = await json<{ credential: string }>(await call(terminalPath, admin.mfaToken, 'POST'), 201);
  assert.notEqual(first.credential, second.credential);
  assert.equal((await call('/terminals', first.credential)).status, 401);
  assert.equal((await call('/terminals', second.credential)).status, 200);

  const key = randomUUID();
  const sale = simulatedSale(terminal.id, key);
  assert.equal((await call('/receipts/ingest', second.credential, 'POST', sale, key)).status, 201);
  assert.equal((await call('/receipts/ingest', second.credential, 'POST', sale, key)).status, 200);
  assert.equal((await call(terminalPath, admin.mfaToken, 'DELETE')).status, 204);
  assert.equal((await call('/terminals', second.credential)).status, 401);

  assert.equal((await call(`${pilot}/merchants/${merchantId}/staff/${cashier.id}`, admin.mfaToken, 'PATCH', { role: 'MANAGER' })).status, 204);
  assert.equal((await call(`/business/${merchantId}/branches`, cashier.token)).status, 200);
  assert.equal((await call(`${pilot}/merchants/${merchantId}/staff/${cashier.id}`, admin.mfaToken, 'DELETE')).status, 204);
  assert.equal((await call(`/business/${merchantId}/branches`, cashier.token)).status, 404);

  assert.equal((await call(`${pilot}/merchants/${merchantId}`, admin.mfaToken, 'PATCH', { suspended: true })).status, 200);
  assert.equal((await json<BusinessApplication>(await call(appPath, owner.token))).state, 'SUSPENDED');
  assert.equal((await call(`/business/${merchantId}/branches`, owner.token)).status, 404);
  assert.equal((await call('/receipts/ingest', owner.token, 'POST', sale, key)).status, 404);
  assert.equal((await call(`${pilot}/users/${owner.id}`, admin.mfaToken, 'PATCH', { suspended: true })).status, 200);
  assert.equal((await call('/me', owner.token)).status, 403);
  const audit = await json<{ items: Array<{ action: string }> }>(await call(pilot + '/security-events?limit=99', admin.mfaToken));
  assert.ok(audit.items.some(({ action }) => action === 'BUSINESS_APPLICATION_APPROVED'));
  assert.ok(audit.items.some(({ action }) => action === 'AGENT_CREDENTIAL_REVOKED'));
});

test('rejected applicants receive no membership and can resubmit', async () => {
  const row = await json<BusinessApplication>(await call(appPath, stranger.token, 'POST', application()), 201);
  const reject = await json<BusinessApplication>(await call(`${pilot}/applications/${row.id}/review`, admin.mfaToken,
    'POST', { decision: 'REJECTED' }));
  assert.equal(reject.state, 'REJECTED');
  assert.equal(reject.merchantId, null);
  const resubmitted = await json<BusinessApplication>(await call(appPath, stranger.token, 'POST', application()), 201);
  assert.equal(resubmitted.id, row.id);
  assert.equal(resubmitted.state, 'PENDING');
});
