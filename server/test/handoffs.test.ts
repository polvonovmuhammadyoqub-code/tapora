import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { simulatedSale, type CustomerPairing, type StartedPairing } from '@tapora/shared';
import { readConfig } from '../src/config.js';
import { localApp } from './local-app.js';

const config = readConfig();
const password = process.env.LOCAL_DEMO_PASSWORD;
const loopback = ['127.0.0.1', 'localhost', '[::1]'];
assert.ok(password && loopback.includes(new URL(config.DATABASE_URL).hostname) &&
  loopback.includes(new URL(config.SUPABASE_URL).hostname), 'Use the synthetic local stack.');

const { server, db, close } = localApp(config);
const firstTerminal = 'b61b99e5-d721-475d-a8a6-aa984e88a003';
const secondTerminal = 'b61b99e5-d721-475d-a8a6-aa984e88b003';
const tokens = new Map<string, string>();
let apiBase: string;

before(async () => {
  const auth = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  for (const account of ['customer', 'customer2', 'cashier', 'manager']) {
    const { data, error } = await auth.auth.signInWithPassword({ email: `${account}@tapora.test`, password });
    assert.ok(!error && data.session, 'Seed the local accounts first.');
    tokens.set(account, data.session.access_token);
  }
  apiBase = await listen(server);
});

async function listen(target: typeof server) {
  target.listen(0, '127.0.0.1');
  await once(target, 'listening');
  const address = target.address();
  assert.ok(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}/api/v1`;
}

after(close);

function api(path: string, options: { account?: string; data?: unknown; cookie?: string; key?: string; origin?: string } = {}) {
  const { account, data, cookie, key, origin } = options;
  return fetch(apiBase + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers: {
      ...(account && { Authorization: `Bearer ${tokens.get(account)}` }),
      ...(data !== undefined && { 'Content-Type': 'application/json' }),
      ...(cookie && { Cookie: cookie }),
      ...(key && { 'Idempotency-Key': key }),
      ...(origin && { Origin: origin }),
    },
    ...(data !== undefined && { body: JSON.stringify(data) }),
  });
}

async function sale(account = 'cashier', terminalId = firstTerminal) {
  const key = randomUUID();
  const data = simulatedSale(terminalId, key);
  const response = await api('/receipts/ingest', { account, data, key });
  assert.equal(response.status, 201);
  const { receiptId } = await response.json();
  return { receiptId: receiptId as string, key, data };
}

async function start(receiptId: string, account = 'cashier') {
  const response = await api(`/staff/receipts/${receiptId}/pairings`, { account, data: {} });
  assert.equal(response.status, 201);
  return await response.json() as StartedPairing;
}

async function connect(pairing: StartedPairing, nfc = false) {
  const response = await api('/handoffs/connect', {
    data: { code: pairing.code, ...(nfc && { terminalPublicId: new URL(pairing.nfcUrl).pathname.split('/').at(-1) }) },
  });
  assert.equal(response.status, 201);
  const setCookie = response.headers.get('Set-Cookie')!;
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  assert.match(setCookie, new RegExp(`Path=/api/v1/handoffs/${pairing.id}`));
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  return { result: await response.json() as CustomerPairing, cookie: setCookie.split(';')[0]! };
}

function confirm(id: string, checkCode: string, account = 'cashier') {
  return api(`/staff/pairings/${id}/confirm`, { account, data: { checkCode } });
}

test('QR connects guests without Auth, isolates an intercepted link, serves a PDF, and permits only one wallet owner', async () => {
  const { receiptId } = await sale();
  const handoff = await start(receiptId);
  const qr = new URL(handoff.qrUrl);
  assert.equal(qr.pathname, '/handoff');
  assert.equal(qr.search, '');
  assert.equal(new URLSearchParams(qr.hash.slice(1)).get('code'), handoff.code);
  const [customer, staleCopy] = await Promise.all([connect(handoff), connect(handoff)]);
  assert.notEqual(customer.result.checkCode, staleCopy.result.checkCode);
  const route = `/handoffs/${handoff.id}`;
  const staffStatus = await api(`/staff/pairings/${handoff.id}`, { account: 'cashier' });
  assert.equal(staffStatus.status, 200);
  assert.deepEqual(await staffStatus.json(), { id: handoff.id, state: 'CONNECTED', expiresAt: handoff.expiresAt });
  assert.match(staffStatus.headers.get('RateLimit-Policy') ?? '', /q=1200/);
  const customerStatus = await api(route + '/status', { cookie: customer.cookie });
  assert.equal(customerStatus.status, 200);
  assert.match(customerStatus.headers.get('RateLimit-Policy') ?? '', /q=1200/);
  assert.match((await api(route + '/receipt', { cookie: customer.cookie })).headers.get('RateLimit-Policy') ?? '', /q=180/);
  assert.equal((await api(route + '/receipt', { cookie: customer.cookie })).status, 404);
  assert.equal((await api(route + '/complete', { cookie: customer.cookie, data: {} })).status, 409);
  assert.equal((await api(route + '/complete', { data: {} })).status, 404);
  const unknownCode = customer.result.checkCode === '00000000' || staleCopy.result.checkCode === '00000000'
    ? (customer.result.checkCode === '00000001' || staleCopy.result.checkCode === '00000001' ? '00000002' : '00000001')
    : '00000000';
  assert.equal((await confirm(handoff.id, unknownCode)).status, 404);
  const started = performance.now();
  assert.equal((await confirm(handoff.id, customer.result.checkCode)).status, 200);
  assert.equal((await confirm(handoff.id, staleCopy.result.checkCode)).status, 410);
  const response = await api(route + '/complete', { cookie: customer.cookie, data: {} });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).saved, false);
  const details = await api(route + '/receipt', { cookie: customer.cookie });
  assert.equal(details.status, 200);
  assert.equal(details.headers.get('Referrer-Policy'), 'no-referrer');
  const itemized = await details.json();
  assert.equal(itemized.id, receiptId);
  assert.equal(itemized.isFiscal, false);
  assert.equal(itemized.items.length, 2);
  assert.ok(itemized.merchantName);
  console.log(`Warm local confirm → guest detail: ${Math.round(performance.now() - started)}ms`);
  const pdf = await api(route + '/pdf', { cookie: customer.cookie });
  assert.equal(pdf.headers.get('Content-Type'), 'application/pdf');
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  assert.equal((await api(route + '/receipt', { cookie: staleCopy.cookie })).status, 404);
  assert.equal((await api(route + '/pdf', { cookie: staleCopy.cookie })).status, 404);
  assert.equal((await api(route + '/complete', { cookie: staleCopy.cookie, data: {} })).status, 409);
  assert.equal((await api(route + '/complete', { cookie: customer.cookie, data: {}, origin: 'https://example.test' })).status, 403);
  assert.equal((await api('/handoffs/connect', { data: { code: handoff.code } })).status, 410);
  assert.equal((await api(`/receipts/${receiptId}`, { account: 'customer' })).status, 404);

  const contenders = ['customer', 'customer2'];
  const owners = await Promise.all(contenders.map((account) => api(route + '/complete', { cookie: customer.cookie, account, data: {} })));
  assert.deepEqual(owners.map((owner) => owner.status).sort(), [200, 410]);
  const winningIndex = owners.findIndex((owner) => owner.ok);
  const winner = contenders[winningIndex];
  assert.equal((await api(`/receipts/${receiptId}`, { account: winner })).status, 200);
  assert.equal((await api(`/receipts/${receiptId}`, { account: contenders[1 - winningIndex] })).status, 404);
  assert.equal((await api(route + '/receipt', { cookie: customer.cookie })).status, 404);
  assert.equal((await api(route + '/complete', { cookie: customer.cookie, account: winner, data: {} })).status, 200);
  assert.equal(await db.auditLog.count({ where: { action: 'RECEIPT_CLAIMED', resourceId: receiptId } }), 1);
  assert.equal((await api(`/staff/receipts/${receiptId}/handoff`, { account: 'cashier', data: { channel: 'QR' } })).status, 409);
});

test('permanent NFC selects the explicit sale across overlapping checkouts and rejects another terminal', async () => {
  const [first, second, foreign] = await Promise.all([sale(), sale(), sale('manager', secondTerminal)]);
  const [one, two, other] = await Promise.all([start(first.receiptId), start(second.receiptId), start(foreign.receiptId, 'manager')]);
  assert.equal(one.nfcUrl, two.nfcUrl);
  assert.notEqual(one.nfcUrl, other.nfcUrl);
  const terminalPublicId = new URL(other.nfcUrl).pathname.split('/').at(-1);
  assert.equal((await api('/handoffs/connect', { data: { code: one.code, terminalPublicId } })).status, 404);
  assert.equal((await api(`/staff/pairings/${one.id}`, { account: 'manager' })).status, 404);
  const [browserOne, browserTwo] = await Promise.all([connect(one, true), connect(two, true)]);
  assert.equal((await api(`/handoffs/${two.id}/status`, { cookie: browserOne.cookie })).status, 404);
  assert.equal((await confirm(one.id, browserOne.result.checkCode)).status, 200);
  assert.equal((await confirm(two.id, browserTwo.result.checkCode)).status, 200);
  const [firstResponse, secondResponse] = await Promise.all([
    api(`/handoffs/${one.id}/complete`, { cookie: browserOne.cookie, data: {}, account: 'customer' }),
    api(`/handoffs/${two.id}/complete`, { cookie: browserTwo.cookie, data: {}, account: 'customer2' }),
  ]);
  assert.equal(firstResponse.status, 200);
  assert.equal(secondResponse.status, 200);
  assert.equal((await firstResponse.json()).receiptId, first.receiptId);
  assert.equal((await secondResponse.json()).receiptId, second.receiptId);
  assert.equal((await api(`/receipts/${first.receiptId}`, { account: 'customer2' })).status, 404);
  const retry = await api('/receipts/ingest', { account: 'cashier', data: first.data, key: first.key });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).receiptId, first.receiptId);
});

test('a tap without a code connects only to the single open sale on that till and still needs the cashier', async () => {
  const { merchantId, storeId } = await db.terminal.findUniqueOrThrow({ where: { id: firstTerminal } });
  const till = await db.terminal.create({ data: { merchantId, storeId, name: `Tap ${randomUUID()}` } });
  const tap = (terminalPublicId = till.publicId) => api('/handoffs/connect', { data: { terminalPublicId } });
  const code = async (response: Response) => (await response.json()).error.code as string;
  // A separate server keeps these taps out of the other tests' connection rate limit.
  const isolated = localApp(config);
  const sharedBase = apiBase;
  apiBase = await listen(isolated.server);
  try {
    assert.equal((await api('/handoffs/connect', { data: {} })).status, 422);
    assert.equal((await tap(randomUUID())).status, 404);
    assert.equal((await tap(till.id)).status, 404);
    const early = await tap();
    assert.equal(early.status, 409);
    assert.equal(await code(early), 'NO_OPEN_SALE');

    const first = await sale('cashier', till.id);
    const one = await start(first.receiptId);
    const tapped = await tap();
    assert.equal(tapped.status, 201);
    const pairing = await tapped.json() as CustomerPairing;
    const cookie = tapped.headers.get('Set-Cookie')!.split(';')[0]!;
    assert.equal(pairing.id, one.id);
    assert.equal((await api(`/handoffs/${one.id}/receipt`, { cookie })).status, 404);
    assert.equal((await api(`/handoffs/${one.id}/complete`, { cookie, data: {} })).status, 409);

    const second = await sale('cashier', till.id);
    const two = await start(second.receiptId);
    const ambiguous = await tap();
    assert.equal(ambiguous.status, 409);
    assert.equal(await code(ambiguous), 'SALE_CODE_REQUIRED');
    assert.equal((await connect(two, true)).result.id, two.id);

    assert.equal((await confirm(one.id, pairing.checkCode)).status, 200);
    assert.equal((await api(`/handoffs/${one.id}/complete`, { cookie, data: {} })).status, 200);
    const receipt = await api(`/handoffs/${one.id}/receipt`, { cookie });
    assert.equal((await receipt.json()).id, first.receiptId);

    await db.handoffConnection.createMany({ data: Array.from({ length: 7 }, (_, index) => ({
      sessionId: two.id, proofDigest: randomUUID().replaceAll('-', '').repeat(2), checkCode: `x${index}`.padEnd(8, 'x'),
    })) });
    const crowded = await tap();
    assert.equal(crowded.status, 409);
    assert.equal(await code(crowded), 'SALE_CODE_REQUIRED');
    assert.equal((await connect(two, true)).result.id, two.id);

    await db.handoffSession.update({ where: { id: two.id }, data: { expiresAt: new Date(1) } });
    assert.equal(await code(await tap()), 'NO_OPEN_SALE');
    await db.terminal.update({ where: { id: till.id }, data: { active: false } });
    assert.equal((await tap()).status, 404);
  } finally {
    apiBase = sharedBase;
    await db.terminal.update({ where: { id: till.id }, data: { active: false } });
    await isolated.close();
  }
});

test('rotation, cancellation and database-clock expiry invalidate old pairing and guest access', async () => {
  const { receiptId } = await sale();
  const old = await start(receiptId);
  const owner = await connect(old);
  const latest = await start(receiptId);
  assert.equal((await api(`/handoffs/${old.id}/status`, { cookie: owner.cookie }).then((res) => res.json())).state, 'CANCELLED');
  assert.equal((await api(`/staff/pairings/${latest.id}/cancel`, { account: 'cashier', data: {} })).status, 200);
  assert.equal((await api('/handoffs/connect', { data: { code: latest.code } })).status, 410);
  const expired = await start(receiptId);
  await db.handoffSession.update({ where: { id: expired.id }, data: { expiresAt: new Date(1) } });
  assert.equal((await api('/handoffs/connect', { data: { code: expired.code } })).status, 410);

  const current = await start(receiptId);
  const browser = await connect(current);
  assert.equal((await confirm(current.id, browser.result.checkCode)).status, 200);
  const options = { cookie: browser.cookie, data: {} };
  assert.equal((await api(`/handoffs/${current.id}/complete`, options)).status, 200);
  await db.handoffConnection.updateMany({ where: { sessionId: current.id }, data: { guestUntil: new Date(1) } });
  assert.equal((await api(`/handoffs/${current.id}/pdf`, { cookie: browser.cookie })).status, 404);
  assert.equal((await api(`/handoffs/${current.id}/complete`, { ...options, account: 'customer' })).status, 410);
});
