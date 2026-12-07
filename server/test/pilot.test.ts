import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import {
  receiptUpdatedEvent, simulatedSale, type AuditEntry, type Handoff, type IngestionResult,
  type ReceiptDetail, type StaffReceipt, type TerminalInfo,
} from '@tapora/shared';
import { io, type Socket } from 'socket.io-client';
import { testAdmin } from './admin-auth.js';
import { localApp } from './local-app.js';
import { readConfig } from '../src/config.js';
import { digest } from '../src/security.js';

const config = readConfig();
const demoPassword = process.env.LOCAL_DEMO_PASSWORD;
const terminalKey = process.env.LOCAL_TERMINAL_KEY;
const local = ['localhost', '127.0.0.1', '[::1]'];
assert.ok(demoPassword && terminalKey && local.includes(new URL(config.DATABASE_URL).hostname) &&
  local.includes(new URL(config.SUPABASE_URL).hostname), 'Use the migrated and seeded local Compose stack for tests.');

const { server, db, close } = localApp(config);
let origin: string;
const people = ['customer', 'customer2', 'cashier', 'owner', 'manager', 'admin'] as const;
type Account = (typeof people)[number];
const tokens = new Map<Account, string>();
const merchant = 'b61b99e5-d721-475d-a8a6-aa984e88a001';
const terminal = 'b61b99e5-d721-475d-a8a6-aa984e88a003';
const otherMerchant = 'b61b99e5-d721-475d-a8a6-aa984e88b001';
const otherTerminal = 'b61b99e5-d721-475d-a8a6-aa984e88b003';

before(async () => {
  const auth = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  for (const account of people) {
    if (account === 'admin') {
      const admin = await testAdmin(config, db, demoPassword);
      tokens.set(account, admin.mfaToken);
      continue;
    }
    const { data, error } = await auth.auth.signInWithPassword({
      email: `${account}@tapora.test`, password: demoPassword,
    });
    assert.ok(data.session && !error, `Sign-in failed for synthetic account ${account}. Run npm run db:seed.`);
    tokens.set(account, data.session.access_token);
  }
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}`;
});

after(close);

function tokenFor(account: Account) {
  const token = tokens.get(account);
  assert.ok(token);
  return token;
}

async function api(path: string, token?: string, data?: unknown, key?: string) {
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (data !== undefined) headers.set('Content-Type', 'application/json');
  if (key !== undefined) headers.set('Idempotency-Key', key);
  return fetch(`${origin}/api/v1${path}`, {
    headers,
    method: data === undefined ? 'GET' : 'POST',
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}

function sale(id = terminal) {
  const key = randomUUID();
  return { key, body: simulatedSale(id, key) };
}

async function newReceipt(account: Account = 'cashier', id = terminal) {
  const input = sale(id);
  const response = await api('/receipts/ingest', tokenFor(account), input.body, input.key);
  assert.equal(response.status, 201);
  return (await response.json() as IngestionResult).receiptId;
}

async function handoff(receiptId: string, channel: 'QR' | 'NFC', account: Account = 'cashier') {
  const response = await api(`/staff/receipts/${receiptId}/handoff`, tokenFor(account), { channel });
  assert.equal(response.status, 201);
  const result = await response.json() as Handoff;
  const link = new URL(result.url);
  const secret = new URLSearchParams(link.hash.slice(1)).get('t');
  assert.ok(secret);
  assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(link.search, '');
  return { ...result, secret, link };
}

test('the local Auth gateway accepts the browser sign-in preflight', async () => {
  const response = await fetch(`${config.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'OPTIONS',
    headers: {
      Origin: config.APP_ORIGIN,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'apikey,authorization,content-type,x-client-info,x-supabase-api-version',
    },
  });
  assert.equal(response.status, 204);
  const allowedOrigin = response.headers.get('access-control-allow-origin');
  assert.ok(allowedOrigin === '*' || allowedOrigin === config.APP_ORIGIN);
  assert.match(response.headers.get('access-control-allow-headers') ?? '', /\bapikey\b/i);
});

test('public config exposes only the publishable key and API requests require credentials', async () => {
  const publicConfig = await api('/config');
  assert.equal(publicConfig.headers.get('cache-control'), 'no-store');
  assert.equal(publicConfig.headers.get('referrer-policy'), 'no-referrer');
  assert.deepEqual(await publicConfig.json(), {
    supabaseUrl: config.SUPABASE_URL, supabasePublishableKey: config.SUPABASE_PUBLISHABLE_KEY,
  });
  const input = sale();
  assert.equal((await api('/receipts/ingest', undefined, input.body, input.key)).status, 401);
  assert.equal((await api('/receipts', 'invalid.token.example')).status, 401);
  assert.equal((await api('/claims', undefined, { token: 'X'.repeat(43), channel: 'QR' })).status, 401);
  assert.equal((await api('/receipts')).status, 401);
  assert.equal((await api('/claims/latest?terminalId=' + terminal)).status, 404);
});

test('tenant and terminal credentials restrict ingestion, queries and handoff issuance', async () => {
  const receiptId = await newReceipt('manager', otherTerminal);
  const foreign = sale(otherTerminal);
  assert.equal((await api('/receipts/ingest', tokenFor('cashier'), foreign.body, foreign.key)).status, 404);
  assert.equal((await api('/receipts/ingest', terminalKey, foreign.body, foreign.key)).status, 404);
  assert.equal((await api(`/staff/receipts/${receiptId}/handoff`, tokenFor('cashier'), { channel: 'QR' })).status, 404);
  assert.equal((await api(`/merchants/${otherMerchant}/receipts`, tokenFor('owner'))).status, 404);
  assert.equal((await api(`/merchants/${merchant}/receipts`, tokenFor('cashier'))).status, 403);
  assert.equal((await api('/admin/audit', tokenFor('owner'))).status, 403);

  const assigned = await api('/terminals', terminalKey);
  assert.equal(assigned.status, 200);
  assert.deepEqual((await assigned.json() as TerminalInfo[]).map((entry) => entry.id), [terminal]);
  const own = sale();
  assert.equal((await api('/receipts/ingest', terminalKey, own.body, own.key)).status, 201);
  assert.equal((await api(`/staff/receipts/${receiptId}/handoff`, terminalKey, { channel: 'QR' })).status, 401);
  assert.equal((await api('/receipts', terminalKey)).status, 401);
});

test('database foreign keys block cross-tenant terminal assignment', async () => {
  const secondTerminal = await db.terminal.findUniqueOrThrow({ where: { id: otherTerminal } });
  await assert.rejects(
    db.terminal.create({ data: { merchantId: merchant, storeId: secondTerminal.storeId, name: 'Invalid assignment' } }),
    { code: 'P2003' },
  );
});

test('ingestion validates fiscal flags, integer currency amounts, totals and idempotency keys', async () => {
  const input = sale();
  const bearer = tokenFor('cashier');
  assert.equal((await api('/receipts/ingest', bearer, { ...input.body, isFiscal: true }, input.key)).status, 422);
  assert.equal((await api('/receipts/ingest', bearer, { ...input.body, currency: 'USD' }, input.key)).status, 422);
  assert.equal((await api('/receipts/ingest', bearer, { ...input.body, totalTiyin: 1.5 }, input.key)).status, 422);
  assert.equal((await api('/receipts/ingest', bearer, { ...input.body, totalTiyin: 1 }, input.key)).status, 422);
  assert.equal((await api('/receipts/ingest', bearer, input.body)).status, 422);
});

test('concurrent duplicate deliveries produce one receipt, one audit event and stable acknowledgement', async () => {
  const input = sale();
  const bearer = tokenFor('cashier');
  const results = await Promise.all(Array.from({ length: 5 }, () =>
    api('/receipts/ingest', bearer, input.body, input.key),
  ));
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 200, 200, 200, 201]);
  const payloads = await Promise.all(results.map((result) => result.json() as Promise<IngestionResult>));
  const ids = new Set(payloads.map((payload) => payload.receiptId));
  assert.equal(ids.size, 1);
  assert.ok(payloads.every((payload) => payload.isFiscal === false));
  assert.equal(await db.receipt.count({ where: { terminalId: terminal, externalSaleId: input.body.externalSaleId } }), 1);
  assert.equal(await db.auditLog.count({
    where: { resourceId: payloads[0]?.receiptId, action: 'RECEIPT_INGESTED' },
  }), 1);
});

test('conflicting idempotency keys and duplicate POS sale IDs return conflict', async () => {
  const input = sale();
  const bearer = tokenFor('cashier');
  assert.equal((await api('/receipts/ingest', bearer, input.body, input.key)).status, 201);
  const alternate = { ...input.body, externalSaleId: 'another-' + input.key };
  assert.equal((await api('/receipts/ingest', bearer, alternate, input.key)).status, 409);
  assert.equal((await api('/receipts/ingest', bearer, input.body, randomUUID())).status, 409);
  const sameSaleDifferentItems = {
    ...input.body,
    items: input.body.items.map((item) => ({ ...item, name: 'Changed' })),
  };
  assert.equal((await api('/receipts/ingest', bearer, sameSaleDifferentItems, input.key)).status, 409);
  assert.equal((await api('/receipts/ingest', tokenFor('manager'), { ...input.body, terminalId: otherTerminal }, input.key)).status, 201);
});

test('QR token is short-lived, stored as a digest and grants only the claimant itemized access', async () => {
  const id = await newReceipt();
  assert.equal((await api(`/receipts/${id}`, tokenFor('customer'))).status, 404);
  assert.equal((await api(`/staff/receipts/${id}/handoff`, tokenFor('customer'), { channel: 'QR' })).status, 404);
  const issued = await handoff(id, 'QR');
  assert.equal(issued.link.pathname, '/claim');
  assert.match(issued.qrImage ?? '', /^data:image\/png;base64,/);
  const ttl = Date.parse(issued.expiresAt) - Date.now();
  assert.ok(ttl > 280_000 && ttl <= 300_000);
  const persisted = await db.claimToken.findUniqueOrThrow({ where: { digest: digest(issued.secret) } });
  assert.notEqual(persisted.digest, issued.secret);
  assert.equal(persisted.receiptId, id);

  const body = { token: issued.secret, channel: 'QR' };
  assert.equal((await api('/claims', tokenFor('customer'), body)).status, 200);
  assert.equal((await api('/claims', tokenFor('customer'), body)).status, 410);
  assert.equal((await api('/claims', tokenFor('customer2'), body)).status, 410);
  const response = await api(`/receipts/${id}`, tokenFor('customer'));
  assert.equal(response.status, 200);
  const detail = await response.json() as ReceiptDetail;
  assert.equal(detail.totalTiyin, 3_800_000);
  assert.equal(detail.items[0]?.lineTotalTiyin, 1_300_000);
  assert.equal(detail.isFiscal, false);
  assert.equal((await api(`/receipts/${id}`, tokenFor('customer2'))).status, 404);
  assert.equal((await api(`/receipts/${id}`, tokenFor('cashier'))).status, 404);
  assert.equal((await api(`/staff/receipts/${id}/handoff`, tokenFor('cashier'), { channel: 'QR' })).status, 409);
});

test('expired token leaves the receipt and claim state unchanged', async () => {
  const id = await newReceipt();
  const { secret } = await handoff(id, 'QR');
  await db.claimToken.update({ where: { digest: digest(secret) }, data: { expiresAt: new Date(Date.now() - 1_000) } });
  assert.equal((await api('/claims', tokenFor('customer'), { token: secret, channel: 'QR' })).status, 410);
  assert.equal((await db.receipt.findUniqueOrThrow({ where: { id } })).claimedById, null);
  assert.equal((await db.claimToken.findUniqueOrThrow({ where: { digest: digest(secret) } })).consumedAt, null);
});

test('NFC uses transaction pairing, rejects the QR channel and revokes the earlier handoff', async () => {
  const id = await newReceipt();
  const qr = await handoff(id, 'QR');
  const pair = await handoff(id, 'NFC');
  assert.equal(pair.link.pathname, '/pair');
  assert.equal(pair.qrImage, undefined);
  assert.equal((await api('/claims', tokenFor('customer'), { token: pair.secret, channel: 'QR' })).status, 404);
  assert.equal((await api('/claims', tokenFor('customer'), { token: qr.secret, channel: 'QR' })).status, 410);
  assert.equal((await api('/claims', undefined, { token: pair.secret, channel: 'NFC' })).status, 401);
  const response = await api('/claims', tokenFor('customer'), { token: pair.secret, channel: 'NFC' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { receiptId: id });
});

test('simultaneous claim attempts have one winner and one audit record', async () => {
  const id = await newReceipt();
  const { secret } = await handoff(id, 'QR');
  const body = { token: secret, channel: 'QR' };
  const results = await Promise.all([
    api('/claims', tokenFor('customer'), body),
    api('/claims', tokenFor('customer2'), body),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 410]);
  const [first] = results;
  const winner = first?.status === 200 ? 'customer' : 'customer2';
  const loser = winner === 'customer' ? 'customer2' : 'customer';
  assert.equal((await api(`/receipts/${id}`, tokenFor(winner))).status, 200);
  assert.equal((await api(`/receipts/${id}`, tokenFor(loser))).status, 404);
  assert.equal(await db.auditLog.count({ where: { resourceId: id, action: 'RECEIPT_CLAIMED' } }), 1);
});

test('merchant and admin views expose only their authorized projections', async () => {
  const id = await newReceipt();
  const response = await api(`/merchants/${merchant}/receipts`, tokenFor('owner'));
  const receipts = await response.json() as StaffReceipt[];
  assert.equal(response.status, 200);
  const receipt = receipts.find((entry) => entry.id === id);
  assert.ok(receipt && !('claimedById' in receipt) && !('idempotencyKey' in receipt));
  const admin = await api('/admin/audit', tokenFor('admin'));
  assert.equal(admin.status, 200);
  const events = await admin.json() as AuditEntry[];
  assert.ok(events.some((entry) => entry.resourceId === id && entry.action === 'RECEIPT_INGESTED'));
  assert.ok(events.every((entry) => !('digest' in entry)));
});

function socketEvent(socket: Socket, event: string) {
  return new Promise<unknown[]>((resolve) => socket.once(event, (...args: unknown[]) => resolve(args)));
}

test('Socket.IO rejects unauthenticated clients and notifies only the claiming account', { timeout: 8_000 }, async () => {
  const opts = { transports: ['websocket'], reconnection: false, autoConnect: false };
  const anonymous = io(origin, opts);
  const customer = io(origin, { ...opts, auth: { accessToken: tokenFor('customer') } });
  const other = io(origin, { ...opts, auth: { accessToken: tokenFor('customer2') } });
  try {
    const rejection = socketEvent(anonymous, 'connect_error');
    anonymous.connect();
    await rejection;
    const connections = [socketEvent(customer, 'connect'), socketEvent(other, 'connect')];
    customer.connect();
    other.connect();
    await Promise.all(connections);
    const id = await newReceipt();
    const { secret } = await handoff(id, 'QR');
    let unexpected = false;
    other.once(receiptUpdatedEvent, () => { unexpected = true; });
    const notification = socketEvent(customer, receiptUpdatedEvent);
    assert.equal((await api('/claims', tokenFor('customer'), { token: secret, channel: 'QR' })).status, 200);
    assert.deepEqual(await notification, []);
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(unexpected, false);
  } finally {
    anonymous.disconnect();
    customer.disconnect();
    other.disconnect();
  }
});

test('claim rate limit applies after authentication', async () => {
  const body = { token: 'X'.repeat(43), channel: 'QR' };
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 13; attempt++) {
    statuses.push((await api('/claims', tokenFor('owner'), body)).status);
  }
  assert.deepEqual(statuses, [...Array(12).fill(404), 429]);
});
