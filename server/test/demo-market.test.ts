import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { demoApi, demoCatalog, demoTerminal, type DemoDelivery, type DemoGuest, type DemoOperator, type DemoReceipt } from '@tapora/shared';
import { createDemoMarket } from '../src/demo-market.js';

async function fixture() {
  const server = createServer();
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const operatorKey = randomBytes(32).toString('base64url');
  let time = Date.now();
  server.on('request', createDemoMarket({ origin, operatorKey, now: () => time }));

  function call(path: string, { cookie, method = 'GET', data, saleKey, source = origin }: {
    cookie?: string; method?: string; data?: unknown; saleKey?: string; source?: string;
  } = {}) {
    return fetch(origin + demoApi + path, {
      method,
      headers: {
        Origin: source,
        ...(cookie ? { Cookie: cookie } : {}),
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(saleKey ? { 'Idempotency-Key': saleKey } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  }
  const proof = (response: Response) => {
    const value = response.headers.get('set-cookie');
    assert.ok(value && value.includes('HttpOnly') && value.includes('SameSite=Strict'));
    return value.split(';')[0]!;
  };
  async function unlock() {
    const response = await call('/session', { method: 'POST', data: { key: operatorKey } });
    assert.equal(response.status, 201);
    return proof(response);
  }

  return { call, origin, unlock, proof, advance: (ms: number) => { time += ms; },
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())) };
}

const input = { payment: 'card', items: [{ productId: 'water', quantity: 3 }, { productId: 'apple', quantity: 2 }] };

test('isolated checkout validates the cart, serializes retries and prevents replay after reset', async () => {
  const f = await fixture();
  try {
    const saleKey = randomUUID();
    const attempt = { method: 'POST', saleKey, data: input };
    assert.equal((await f.call('/sales', attempt)).status, 401);
    const first = await f.unlock();
    const other = await f.unlock();
    assert.equal((await f.call('/sales', { ...attempt, cookie: first, source: 'https://unrelated.invalid' })).status, 403);
    assert.equal((await f.call('/sales', { ...attempt, cookie: first,
      data: { ...input, items: [{ productId: 'water', quantity: 0 }] } })).status, 422);
    assert.equal((await f.call('/sales', { ...attempt, cookie: first,
      data: { ...input, items: [{ productId: 'unknown-product', quantity: 1 }] } })).status, 422);
    assert.equal((await f.call('/sales', { ...attempt, cookie: first,
      data: { ...input, totalTiyin: 1 } })).status, 422);
    const replies = await Promise.all([f.call('/sales', { ...attempt, cookie: first }), f.call('/sales', { ...attempt, cookie: first })]);
    assert.deepEqual(replies.map((r) => r.status).sort(), [200, 201]);
    const results: DemoReceipt[] = await Promise.all(replies.map((r) => r.json()));
    assert.deepEqual(results[0], results[1]);
    const receipt = results[0]!;
    assert.equal(receipt.totalTiyin, (3 * 4500 + 2 * 10900) * 100);
    assert.equal(receipt.isFiscal, false);
    assert.equal(receipt.terminal, demoTerminal);
    assert.equal(receipt.status, 'SIMULATED_PAID');
    assert.equal(demoCatalog.length, 24);
    assert.equal((await f.call('/sales', { ...attempt, cookie: first, data: { ...input, payment: 'cash' } })).status, 409);
    assert.equal((await f.call('/sales/' + receipt.id + '/handoff', { method: 'POST', cookie: other })).status, 404);
    const own = await (await f.call('/session', { cookie: first })).json() as DemoOperator;
    const isolated = await (await f.call('/session', { cookie: other })).json() as DemoOperator;
    assert.equal(own.dashboard.transactions, 1);
    assert.equal(isolated.dashboard.transactions, 0);
    assert.equal((await fetch(f.origin + '/api/v1/me')).status, 404);
    await f.call('/session/sales', { method: 'DELETE', cookie: first });
    assert.equal((await f.call('/sales', { ...attempt, cookie: first })).status, 409);
    assert.equal(((await (await f.call('/session', { cookie: first })).json()) as DemoOperator).latest, null);
  } finally { await f.close(); }
});

test('stable NFC terminal and QR use the same pairing and only the approved phone can consume it', async () => {
  const f = await fixture();
  try {
    const cashier = await f.unlock();
    const receipt: DemoReceipt = await (await f.call('/sales', { method: 'POST', cookie: cashier, data: input, saleKey: randomUUID() })).json();
    const sale = '/sales/' + receipt.id;
    const delivery: DemoDelivery = await (await f.call(sale + '/handoff', { method: 'POST', cookie: cashier })).json();
    const qr = await f.call(sale + '/qr/' + delivery.id, { cookie: cashier });
    assert.equal(qr.headers.get('content-type'), 'image/png');
    assert.equal(Buffer.from(await qr.arrayBuffer()).subarray(1, 4).toString(), 'PNG');
    assert.equal(new URL(delivery.qrUrl).hash, '#code=' + delivery.code);
    assert.equal(delivery.nfcUrl, f.origin + '/demo-pos/tap/' + demoTerminal);
    assert.equal((await f.call('/connect', { method: 'POST', data: { code: delivery.code, terminal: 'wrong' } })).status, 422);
    assert.equal((await f.call('/connect', { method: 'POST', data: { code: 'ABCD1234AABB', terminal: demoTerminal } })).status, 404);
    const qrPhone = await f.call('/connect', { method: 'POST', data: { code: delivery.code } });
    const tapped = await f.call('/connect', { method: 'POST', data: { terminal: demoTerminal } });
    assert.equal(tapped.status, 201);
    const guest: DemoGuest = await tapped.json();
    const publicPath = '/guest/' + guest.id;
    const cookie = f.proof(tapped);
    const other = f.proof(qrPhone);
    assert.equal((await f.call(publicPath)).status, 404);
    assert.equal((await f.call(publicPath + '/pdf', { cookie })).status, 404);
    assert.equal((await f.call(publicPath + '/claim', { method: 'POST', cookie })).status, 409);
    assert.equal((await f.call(sale + '/confirm', { method: 'POST', cookie: cashier, data: { checkCode: guest.checkCode } })).status, 200);
    assert.equal((await f.call('/connect', { method: 'POST', data: { code: delivery.code } })).status, 410);
    f.advance(2600);
    const concurrent = await Promise.all([cookie, other, cookie].map((proof) => f.call(publicPath + '/claim', { method: 'POST', cookie: proof })));
    assert.deepEqual(concurrent.map((r) => r.status), [200, 410, 200]);
    assert.equal(((await concurrent[0]!.json()) as DemoGuest).receipt?.id, receipt.id);
    const pdf = await f.call(publicPath + '/pdf?lang=uz', { cookie });
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    const dashboard = ((await (await f.call('/session', { cookie: cashier })).json()) as DemoOperator).dashboard;
    assert.equal(dashboard.nfcClaims, 1);
    assert.equal(dashboard.qrClaims, 0);
    assert.equal(dashboard.averageSeconds, 2.6);
    assert.equal(dashboard.simulatedPaperAvoided, 1);
    f.advance(30 * 60_000);
    assert.equal((await f.call(publicPath + '/pdf', { cookie })).status, 404);

    const another: DemoReceipt = await (await f.call('/sales', { method: 'POST', cookie: cashier, data: input, saleKey: randomUUID() })).json();
    const nextPath = '/sales/' + another.id;
    const expired: DemoDelivery = await (await f.call(nextPath + '/handoff', { method: 'POST', cookie: cashier })).json();
    assert.equal(expired.nfcUrl, delivery.nfcUrl);
    f.advance(3 * 60_000);
    assert.equal((await f.call('/connect', { method: 'POST', data: { code: expired.code } })).status, 410);
    const renewed: DemoDelivery = await (await f.call(nextPath + '/handoff', { method: 'POST', cookie: cashier })).json();
    assert.notEqual(renewed.code, expired.code);
    await f.call(nextPath + '/cancel', { method: 'POST', cookie: cashier });
    assert.equal((await f.call('/connect', { method: 'POST', data: { code: renewed.code } })).status, 410);
    f.advance(4 * 60 * 60_000);
    assert.equal((await f.call('/session', { cookie: cashier })).status, 401);
  } finally { await f.close(); }
});


test('code-free NFC rejects missing or ambiguous active sales and preserves cashier approval', async () => {
  const f = await fixture();
  try {
    const cashier = await f.unlock();
    const other = await f.unlock();
    const tap = () => f.call('/connect', { method: 'POST', data: { terminal: demoTerminal } });
    assert.equal((await tap()).status, 409);
    const first: DemoReceipt = await (await f.call('/sales', { method: 'POST', cookie: cashier, data: input, saleKey: randomUUID() })).json();
    const second: DemoReceipt = await (await f.call('/sales', { method: 'POST', cookie: other, data: input, saleKey: randomUUID() })).json();
    await f.call('/sales/' + first.id + '/handoff', { method: 'POST', cookie: cashier });
    const delivery: DemoDelivery = await (await f.call('/sales/' + second.id + '/handoff', { method: 'POST', cookie: other })).json();
    assert.equal((await tap()).status, 409);
    const explicit = await f.call('/connect', { method: 'POST', data: { terminal: demoTerminal, code: delivery.code } });
    assert.equal(explicit.status, 201);
    const guest: DemoGuest = await explicit.json();
    assert.equal(guest.receipt, undefined);
    assert.equal((await f.call('/guest/' + guest.id + '/claim', { method: 'POST', cookie: f.proof(explicit) })).status, 409);
  } finally { await f.close(); }
});
