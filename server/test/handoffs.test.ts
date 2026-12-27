import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { simulatedSale, type CustomerPairing, type ShopMenu, type StartedPairing } from '@tapora/shared';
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
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  apiBase = `http://127.0.0.1:${address.port}/api/v1`;
});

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

test('the shop menu follows receipt access and lists only what the shop chose to show', async () => {
  const { merchantId } = await db.terminal.findUniqueOrThrow({ where: { id: firstTerminal } });
  const other = await db.terminal.findUniqueOrThrow({ where: { id: secondTerminal } });
  const tag = randomUUID();
  const product = (name: string, fields = {}) => ({
    merchantId, sku: randomUUID(), name: `${name} ${tag}`, listPriceTiyin: 450000n, sharePrices: true, ...fields,
  });
  const now = Date.now();
  const offer = (title: string, from: number, to: number, fields = {}) => ({
    merchantId, title: `${title} ${tag}`, description: 'Synthetic offer', active: true,
    startsAt: new Date(now + from), endsAt: new Date(now + to), ...fields,
  });
  const mine = { where: { name: { endsWith: tag } } };
  await db.product.createMany({ data: [
    product('Shown'), product('Private', { sharePrices: false }), product('Retired', { active: false }),
    product('Foreign', { merchantId: other.merchantId }),
  ] });
  await db.partnerOffer.createMany({ data: [
    offer('Running', -60_000, 60_000), offer('Ended', -120_000, -60_000), offer('Later', 60_000, 120_000),
    offer('Draft', -60_000, 60_000, { active: false }), offer('Elsewhere', -60_000, 60_000, { merchantId: other.merchantId }),
  ] });
  try {
    const { receiptId } = await sale();
    const handoff = await start(receiptId);
    const browser = await connect(handoff);
    const guestMenu = `/handoffs/${handoff.id}/menu`;
    const ownedMenu = `/receipts/${receiptId}/menu`;
    const names = async (response: Response) => {
      assert.equal(response.status, 200);
      const menu = await response.json() as ShopMenu;
      return [...menu.products.map((item) => item.name), ...menu.offers.map((item) => item.title)]
        .filter((name) => name.endsWith(tag));
    };
    assert.equal((await api(guestMenu, { cookie: browser.cookie })).status, 404);
    assert.equal((await confirm(handoff.id, browser.result.checkCode)).status, 200);
    assert.equal((await api(`/handoffs/${handoff.id}/complete`, { cookie: browser.cookie, data: {} })).status, 200);
    assert.equal((await api(guestMenu)).status, 404);
    assert.deepEqual(await names(await api(guestMenu, { cookie: browser.cookie })), [`Shown ${tag}`, `Running ${tag}`]);
    assert.equal((await api(ownedMenu, { account: 'customer' })).status, 404);

    assert.equal((await api(`/handoffs/${handoff.id}/complete`, { cookie: browser.cookie, account: 'customer', data: {} })).status, 200);
    assert.equal((await api(guestMenu, { cookie: browser.cookie })).status, 404);
    assert.deepEqual(await names(await api(ownedMenu, { account: 'customer' })), [`Shown ${tag}`, `Running ${tag}`]);
    assert.equal((await api(ownedMenu, { account: 'customer2' })).status, 404);
    assert.equal((await api(ownedMenu)).status, 401);
  } finally {
    await db.product.deleteMany(mine);
    await db.partnerOffer.deleteMany({ where: { title: { endsWith: tag } } });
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
