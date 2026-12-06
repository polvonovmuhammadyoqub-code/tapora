import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { localApp } from './local-app.js';
import { testAdmin } from './admin-auth.js';
import { readConfig } from '../src/config.js';
import { digest } from '../src/security.js';
import { dispatchTelegram, reconcileTelegram } from '../src/advanced/telegram.js';
import type { AnalyticsReport } from '../src/advanced/analytics.js';

const config = readConfig();
const local = ['localhost', '127.0.0.1', '[::1]'];
const password = process.env.LOCAL_DEMO_PASSWORD;
const provisioningKey = process.env.LOCAL_AUTH_ADMIN_KEY;
assert.ok(password && provisioningKey && local.includes(new URL(config.DATABASE_URL).hostname) &&
  local.includes(new URL(config.SUPABASE_URL).hostname), 'Use the migrated and seeded local stack.');
const { server, db, runtimeDb, close } = localApp(config);
const people = ['customer', 'customer2', 'cashier', 'owner', 'manager', 'admin'] as const;
type Person = (typeof people)[number];
const identities = new Map<Person, { id: string; token: string }>();
const merchantId = randomUUID();
const foreignMerchantId = randomUUID();
const storeId = randomUUID();
const foreignStore = randomUUID();
const terminalId = randomUUID();
const testKey = 'tpr_' + Buffer.from(randomUUID().replaceAll('-', '')).toString('base64url');
const business = `/business/${merchantId}`;
const owner = 'owner';
let origin = '';

before(async () => {
  const auth = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const provisioner = createClient(config.SUPABASE_URL, provisioningKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const suffix = randomUUID();
  for (const person of people) {
    if (person === 'admin') {
      const admin = await testAdmin(config, db, password);
      identities.set(person, { id: admin.id, token: admin.mfaToken });
      continue;
    }
    let email = `${person}@tapora.test`;
    if (person === 'customer' || person === 'customer2') {
      email = `${person}-${suffix}@tapora.test`;
      const created = await provisioner.auth.admin.createUser({ email, password, email_confirm: true });
      assert.ok(created.data.user && !created.error, 'Synthetic customer account creation failed.');
      await db.user.create({ data: { id: created.data.user.id } });
    }
    const { data, error } = await auth.auth.signInWithPassword({ email, password });
    assert.ok(data.session && data.user && !error, `Synthetic sign-in failed for ${person}.`);
    identities.set(person, { id: data.user.id, token: data.session.access_token });
  }
  await db.$transaction(async (tx) => {
    await tx.merchant.createMany({ data: [
      { id: merchantId, name: 'Phase 2 synthetic market' },
      { id: foreignMerchantId, name: 'Phase 2 other synthetic market' },
    ] });
    await tx.store.createMany({ data: [
      { id: storeId, merchantId, name: 'Tashkent test branch' },
      { id: foreignStore, merchantId: foreignMerchantId, name: 'Other test branch' },
    ] });
    await tx.terminal.create({
      data: { id: terminalId, merchantId, storeId, name: 'Synthetic terminal', credentialHash: digest(testKey) },
    });
    await tx.staffMembership.createMany({ data: [
      { userId: identity(owner).id, merchantId, role: 'OWNER' },
      { userId: identity('cashier').id, merchantId, role: 'CASHIER' },
      { userId: identity('manager').id, merchantId: foreignMerchantId, role: 'MANAGER' },
    ] });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/api/v1`;
});

after(close);

function identity(person: Person) {
  const match = identities.get(person);
  assert.ok(match);
  return match;
}

function call(path: string, person?: Person | 'terminal', method = 'GET', data?: unknown, key = randomUUID().toString()) {
  const headers = new Headers();
  if (person) headers.set('Authorization', `Bearer ${person === 'terminal' ? testKey : identity(person).token}`);
  if (method !== 'GET' && key) headers.set('Idempotency-Key', key);
  if (data !== undefined) headers.set('Content-Type', 'application/json');
  return fetch(origin + path, { headers, method, body: data === undefined ? undefined : JSON.stringify(data) });
}

async function body<T>(response: Response, expected = 200) {
  assert.equal(response.status, expected, response.status === expected ? undefined : await response.text());
  return await response.json() as T;
}

const listing = <T>(response: Response) => body<{ items: T[]; hasMore: boolean }>(response);
async function mutation(response: Response, expected = 201) {
  return body<{ id: string; replayed: boolean }>(response, expected);
}

async function sale({
  price = 1_000, date = '2026-06-07T19:00:00.000Z', method = 'CARD', productId,
  person = 'cashier',
}: { price?: number; date?: string; method?: string; productId?: string; person?: Person | 'terminal' } = {}) {
  const saleId = randomUUID();
  return body<{ receiptId: string }>(await call('/receipts/ingest', person, 'POST', {
    terminalId, externalSaleId: saleId, occurredAt: date, currency: 'UZS', paymentMethod: method, totalTiyin: price,
    items: [{ name: 'Чой / Choy', quantity: 1, unitPriceTiyin: price, productId }],
  }, saleId), 201);
}

async function claim(receiptId: string, person: Person = 'customer') {
  const reply = await body<{ url: string }>(await call(`/staff/receipts/${receiptId}/handoff`, owner, 'POST', {
    channel: 'QR',
  }), 201);
  const token = new URLSearchParams(new URL(reply.url).hash.slice(1)).get('t');
  return body<{ receiptId: string }>(await call('/claims', person, 'POST', { channel: 'QR', token }));
}

test('business permissions, cashier branch assignment and branch deactivation restrict receipt intake', async () => {
  assert.equal((await call(`${business}/branches`)).status, 401);
  assert.equal((await call(`${business}/branches`, 'cashier')).status, 403);
  assert.equal((await call(`${business}/branches`, 'manager')).status, 404);
  assert.equal((await call(`${business}/branches`, 'terminal')).status, 401);
  const branch = await mutation(await call(`${business}/branches`, owner, 'POST', { name: 'Synthetic branch two' }));
  const cashier = identity('cashier').id;
  assert.equal((await call(`${business}/cashiers/${cashier}`, owner, 'PUT', { storeId: foreignStore })).status, 404);
  await mutation(await call(`${business}/cashiers/${cashier}`, owner, 'PUT', { storeId: branch.id }), 200);
  const assigned = await listing<{ userId: string; storeId: string }>(await call(`${business}/cashiers`, owner));
  assert.deepEqual(assigned.items.map(({ userId, storeId }) => [userId, storeId]), [[cashier, branch.id]]);
  const terminals = await body<Array<{ id: string }>>(await call('/terminals', 'cashier'));
  assert.ok(!terminals.some((terminal) => terminal.id === terminalId));
  const blocked = await call('/receipts/ingest', 'cashier', 'POST', {
    terminalId, externalSaleId: randomUUID(), occurredAt: '2026-06-07T19:00:00.000Z', currency: 'UZS',
    totalTiyin: 1000, items: [{ name: 'Tea', quantity: 1, unitPriceTiyin: 1000 }],
  });
  assert.equal(blocked.status, 404);
  await mutation(await call(`${business}/cashiers/${cashier}`, owner, 'DELETE'), 200);
  assert.equal((await call(`${business}/cashiers/${cashier}`, owner, 'PUT', { storeId })).status, 404);
  assert.equal((await call(`${business}/cashiers/${identity(owner).id}`, owner, 'PUT', { storeId })).status, 404);
  const invitation = await body<{ url: string }>(await call(`${business}/cashier-invitations`, owner, 'POST', {
    email: 'cashier@tapora.test', storeId,
  }), 201);
  const invitationToken = new URLSearchParams(new URL(invitation.url).hash.slice(1)).get('invite');
  assert.equal((await call('/onboarding/staff-invitations/accept', 'cashier', 'POST', { token: invitationToken })).status, 200);
  await mutation(await call(`${business}/branches/${storeId}`, owner, 'PATCH', { active: false }), 200);
  const auth = await call('/terminals', 'terminal');
  assert.equal(auth.status, 401);
  await mutation(await call(`${business}/branches/${storeId}`, owner, 'PATCH', { name: 'Renamed synthetic branch' }), 200);
  assert.equal((await db.store.findUniqueOrThrow({ where: { id: storeId } })).active, false);
  await mutation(await call(`${business}/branches/${storeId}`, owner, 'PATCH', { active: true }), 200);
  const branches = await listing<{ id: string; active: boolean }>(await call(`${business}/branches`, owner));
  assert.deepEqual(branches.items.map((row) => row.id).sort(), [storeId, branch.id].sort());
  assert.ok(branches.items.every((row) => row.active));
  const foreignBranches = await listing<{ id: string }>(await call(`/business/${foreignMerchantId}/branches`, 'manager'));
  assert.ok(!foreignBranches.items.some((row) => row.id === storeId));
  await assert.rejects(db.terminal.update({ where: { id: terminalId }, data: { storeId: branch.id } }));
});

test('Tashkent day, ISO week, month and year boundaries classify sales and refunds independently', async () => {
  await sale({ price: 1_200, date: '2026-06-07T18:59:59.999Z', method: 'CASH' });
  const monday = await sale({ price: 2_300 });
  await sale({ price: 1_201, date: '2026-06-08T18:59:59.999Z', method: 'OTHER', person: 'terminal' });
  await sale({ price: 7_000, date: '2025-12-31T18:59:59.999Z', method: 'CASH' });
  await sale({ price: 8_000, date: '2025-12-31T19:00:00.000Z', method: 'CASH' });
  const refund = {
    receiptId: monday.receiptId, amountTiyin: 700, externalRef: randomUUID(),
    occurredAt: '2026-06-08T19:00:00.000Z', reason: 'RETURN',
  };
  await mutation(await call(`${business}/refunds`, owner, 'POST', refund));
  const report = async (period: string, date: string, filter = '') => body<AnalyticsReport>(
    await call(`${business}/analytics?period=${period}&date=${date}${filter}`, owner),
  );
  const day = await report('day', '2026-06-08');
  assert.deepEqual([day.revenueTiyin, day.netSalesTiyin, day.transactionCount, day.averageReceiptTiyin], ['3501', '3501', 2, '1751']);
  assert.equal(day.startDate, '2026-06-08');
  assert.deepEqual(day.paymentMethods.map((row) => [row.paymentMethod, row.revenueTiyin]), [['CARD', '2300'], ['OTHER', '1201']]);
  const refundDay = await report('day', '2026-06-09');
  assert.deepEqual([refundDay.revenueTiyin, refundDay.refundTiyin, refundDay.netSalesTiyin, refundDay.transactionCount], ['0', '700', '-700', 0]);
  assert.equal((await report('week', '2026-06-10')).netSalesTiyin, '2801');
  assert.equal((await report('month', '2026-06-10')).netSalesTiyin, '4001');
  assert.equal((await report('year', '2026-12-01')).netSalesTiyin, '12001');
  assert.equal((await report('day', '2026-06-08', `&storeId=${storeId}&cashierId=${identity('cashier').id}`)).revenueTiyin, '2300');
  assert.equal(day.products[0]?.unitsSold, 2);
  assert.equal((await call(`${business}/analytics?period=week&date=2026-06-08&storeId=${foreignStore}`, owner)).status, 404);
});

test('exports are authenticated binary PDF and Excel attachments', async () => {
  const path = `${business}/reports/sales?period=day&date=2026-06-08`;
  assert.equal((await call(`${path}&format=pdf`, 'manager')).status, 404);
  const pdf = await call(`${path}&format=pdf`, owner);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition') ?? '', /^attachment; filename="tapora-sales-2026-06-08.pdf"$/);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  const workbook = await call(`${path}&format=xlsx`, owner);
  assert.equal(workbook.status, 200);
  const zip = Buffer.from(await workbook.arrayBuffer());
  assert.deepEqual(zip.subarray(0, 4), Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  assert.ok(zip.includes('xl/worksheets/sheet3.xml'));
});

test('inventory is tenant-scoped, transactional, idempotent and cannot fall below zero', async () => {
  const sku = randomUUID();
  const product = await mutation(await call(`${business}/products`, owner, 'POST', { sku, name: '=Tea', listPriceTiyin: 1500 }));
  const other = await mutation(await call(`/business/${foreignMerchantId}/products`, 'manager', 'POST', {
    sku, name: 'Other product', listPriceTiyin: 1500,
  }));
  const path = `${business}/inventory/movements`;
  const input = { storeId, productId: product.id, delta: 4, reason: 'OPENING' };
  const key = randomUUID();
  const attempts = await Promise.all([call(path, owner, 'POST', input, key), call(path, owner, 'POST', input, key)]);
  assert.deepEqual(attempts.map((response) => response.status).sort(), [200, 201]);
  const results = await Promise.all(attempts.map((response) => response.json() as Promise<{ id: string }>));
  assert.equal(results[0]?.id, results[1]?.id);
  assert.equal((await call(path, owner, 'POST', { ...input, delta: 5 }, key)).status, 409);
  assert.equal((await call(path, owner, 'POST', { ...input, productId: other.id })).status, 404);
  const transfer = { ...input, delta: -3, reason: 'SALE' };
  const sales = await Promise.all([call(path, owner, 'POST', transfer), call(path, owner, 'POST', transfer)]);
  assert.deepEqual(sales.map((response) => response.status).sort(), [201, 409]);
  const stock = await listing<{ quantity: number }>(await call(`${business}/inventory?productId=${product.id}`, owner));
  assert.equal(stock.items[0]?.quantity, 1);
  assert.equal(await db.advancedEvent.count({ where: { merchantId, action: 'INVENTORY_ADJUSTED' } }), 2);
  const products = await listing<{ id: string }>(await call(`${business}/products`, owner));
  assert.deepEqual(products.items.map((row) => row.id), [product.id]);
  const movements = await listing<{ delta: number }>(await call(`${path}?productId=${product.id}`, owner));
  assert.deepEqual(movements.items.map(({ delta }) => delta).sort((a, b) => a - b), [-3, 4]);
  const audit = await listing<{ action: string; resourceId: string }>(await call(`${business}/activity`, owner));
  assert.ok(audit.items.some((row) => row.action === 'INVENTORY_ADJUSTED' && row.resourceId === results[0]?.id));
});

test('refunds cap the original receipt under concurrency and reverse the simulated loyalty ledger', async () => {
  const sold = await sale({ price: 10_000 });
  await claim(sold.receiptId);
  await mutation(await call(`${business}/loyalty/program`, owner, 'PUT', {
    enabled: true, spendUnitTiyin: 1000, pointsPerUnit: 2, cashbackBps: 500,
  }), 200);
  const awardKey = randomUUID();
  const awardPath = `/customer/loyalty/receipts/${sold.receiptId}/accrual`;
  assert.equal((await call(awardPath, 'customer2', 'POST')).status, 404);
  const award = await mutation(await call(awardPath, 'customer', 'POST', undefined, awardKey));
  assert.deepEqual(await mutation(await call(awardPath, 'customer', 'POST', undefined, awardKey), 200), { id: award.id, replayed: true });
  assert.equal((await call(awardPath, 'customer', 'POST')).status, 409);
  const base = { receiptId: sold.receiptId, occurredAt: '2026-06-09T00:00:00.000Z', reason: 'RETURN', amountTiyin: 6000 };
  const path = `${business}/refunds`;
  const externalRef = randomUUID();
  const refunds = await Promise.all([
    call(path, owner, 'POST', { ...base, externalRef }, externalRef),
    call(path, owner, 'POST', { ...base, externalRef: randomUUID() }),
  ]);
  assert.deepEqual(refunds.map((response) => response.status).sort(), [201, 409]);
  const ledger = await body<{ simulated: boolean; balances: Array<{ points: string; cashbackTiyin: string }> }>(
    await call('/customer/loyalty', 'customer'),
  );
  assert.equal(ledger.simulated, true);
  assert.deepEqual(ledger.balances.map(({ points, cashbackTiyin }) => [points, cashbackTiyin]), [['8', '200']]);
  const [refund] = await db.refund.findMany({ where: { receiptId: sold.receiptId } });
  assert.equal(refund?.amountTiyin, 6000n);
  const program = await body<{ simulated: boolean; spendUnitTiyin: number }>(await call(`${business}/loyalty/program`, owner));
  assert.deepEqual([program.simulated, program.spendUnitTiyin], [true, 1000]);
  const posted = await listing<{ amountTiyin: number }>(await call(`${path}?receiptId=${sold.receiptId}`, owner));
  assert.deepEqual(posted.items.map((entry) => entry.amountTiyin), [6000]);
  const detail = await body<{ refundTiyin: number; netTiyin: number }>(await call(`/customer/receipts/${sold.receiptId}`, 'customer'));
  assert.deepEqual([detail.refundTiyin, detail.netTiyin], [6000, 4000]);
  assert.equal((await call(`/business/${foreignMerchantId}/refunds`, 'manager', 'POST', { ...base, externalRef })).status, 404);
});

test('receipt search, categories, spending, PDF and paper estimates are private', async () => {
  const { receiptId } = await sale({ price: 3131, date: '2026-07-01T19:00:00.000Z', method: 'WALLET' });
  await claim(receiptId);
  const profile = await mutation(await call('/customer/profile', 'customer', 'POST'), 200);
  const self = await body<{ id: string; isAdmin: boolean }>(await call('/me', 'customer'));
  assert.deepEqual([profile.id, self.id, self.isAdmin], [identity('customer').id, identity('customer').id, false]);
  const category = await mutation(await call('/customer/categories', 'customer', 'POST', { name: 'Test groceries' }));
  const categories = await listing<{ id: string; name: string }>(await call('/customer/categories', 'customer'));
  assert.deepEqual(categories.items, [{ id: category.id, name: 'Test groceries' }]);
  assert.deepEqual((await listing(await call('/customer/categories', 'customer2'))).items, []);
  await mutation(await call(`/customer/receipts/${receiptId}/category`, 'customer', 'PUT', { categoryId: category.id }), 200);
  assert.equal((await call(`/customer/receipts/${receiptId}/category`, 'customer2', 'PUT', { categoryId: category.id })).status, 404);
  const path = `/customer/receipts?from=2026-07-02&to=2026-07-03&q=Choy&categoryId=${category.id}&paymentMethod=WALLET`;
  assert.deepEqual((await listing<{ id: string }>(await call(path, 'customer'))).items.map(({ id }) => id), [receiptId]);
  assert.deepEqual((await listing(await call(path, 'customer2'))).items, []);
  assert.equal((await call(`/customer/receipts/${receiptId}`, 'customer2')).status, 404);
  const own = await body<Array<{ id: string }>>(await call('/receipts', 'customer'));
  assert.ok(own.some((row) => row.id === receiptId));
  const spend = await body<{ receiptCount: number; netTiyin: string }>(
    await call('/customer/spending?from=2026-07-02&to=2026-07-03', 'customer'),
  );
  assert.deepEqual([spend.receiptCount, spend.netTiyin], [1, '3131']);
  assert.equal((await call(`/customer/receipts/${receiptId}/pdf`, 'customer2')).status, 404);
  const pdf = await call(`/customer/receipts/${receiptId}/pdf`, 'customer');
  assert.equal(pdf.status, 200);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  const paper = await body<{ digitalReceiptCount: number; potentialPaperLengthMm: number; actualPaperSavedMm: null }>(
    await call('/customer/paper-savings', 'customer'),
  );
  assert.equal(paper.actualPaperSavedMm, null);
  assert.equal(paper.potentialPaperLengthMm, paper.digitalReceiptCount * 150);
});

test('warranties and shopping list items enforce ownership and valid references', async () => {
  const { receiptId } = await sale();
  await claim(receiptId);
  const warranty = { receiptId, position: 0, expiresOn: '2027-06-08', details: 'Synthetic warranty' };
  assert.equal((await call('/customer/warranties', 'customer2', 'POST', warranty)).status, 404);
  assert.equal((await call('/customer/warranties', 'customer', 'POST', { ...warranty, position: 99 })).status, 404);
  const item = await mutation(await call('/customer/warranties', 'customer', 'POST', warranty));
  assert.equal((await call(`/customer/warranties/${item.id}`, 'customer2', 'DELETE')).status, 404);
  await mutation(await call(`/customer/warranties/${item.id}`, 'customer', 'PATCH', { expiresOn: '2027-07-01' }), 200);
  const warranties = await listing<{ id: string; expiresOn: string }>(await call('/customer/warranties', 'customer'));
  assert.equal(warranties.items.find((row) => row.id === item.id)?.expiresOn, '2027-07-01');
  await mutation(await call(`/customer/warranties/${item.id}`, 'customer', 'DELETE'), 200);
  assert.equal(await db.warranty.count({ where: { id: item.id } }), 0);
  const list = await mutation(await call('/customer/shopping-lists', 'customer', 'POST', { name: 'Test list' }));
  await mutation(await call(`/customer/shopping-lists/${list.id}`, 'customer', 'PATCH', { name: 'Updated synthetic list' }), 200);
  const lists = await listing<{ id: string; name: string }>(await call('/customer/shopping-lists', 'customer'));
  assert.equal(lists.items.find((row) => row.id === list.id)?.name, 'Updated synthetic list');
  const path = `/customer/shopping-lists/${list.id}/items`;
  assert.equal((await call(path, 'customer2')).status, 404);
  const shoppingItem = await mutation(await call(path, 'customer', 'POST', { name: 'Milk', quantity: 2 }));
  assert.equal((await call(`${path}/${shoppingItem.id}`, 'customer2', 'PATCH', { checked: true })).status, 404);
  await mutation(await call(`${path}/${shoppingItem.id}`, 'customer', 'PATCH', { checked: true }), 200);
  assert.equal((await listing<{ checked: boolean }>(await call(path, 'customer'))).items[0]?.checked, true);
  await mutation(await call(`${path}/${shoppingItem.id}`, 'customer', 'DELETE'), 200);
  assert.deepEqual((await listing(await call(path, 'customer'))).items, []);
  await mutation(await call(`/customer/shopping-lists/${list.id}`, 'customer', 'DELETE'), 200);
  assert.equal((await call(path, 'customer')).status, 404);
});

test('family receipt access requires both parties and ends when revoked', async () => {
  const { receiptId } = await sale();
  await claim(receiptId);
  const recipientId = identity('customer2').id;
  const invite = await mutation(await call('/customer/family-shares', 'customer', 'POST', { receiptId, recipientId }));
  const path = `/customer/family-shares/${invite.id}`;
  const list = await listing<{ id: string; receiptId?: string }>(await call('/customer/family-shares', 'customer2'));
  assert.equal(list.items.find((entry) => entry.id === invite.id)?.receiptId, undefined);
  assert.equal((await call(`${path}/receipt`, 'customer2')).status, 404);
  assert.equal((await call(`${path}/decision`, 'customer', 'POST', { accept: true })).status, 404);
  await mutation(await call(`${path}/decision`, 'customer2', 'POST', { accept: true }), 200);
  assert.equal((await call(`${path}/receipt`, 'customer2')).status, 200);
  assert.equal((await call(`${path}/receipt`, 'manager')).status, 404);
  assert.equal((await call(`/customer/receipts/${receiptId}/pdf`, 'customer2')).status, 404);
  await mutation(await call(path, 'customer', 'DELETE'), 200);
  assert.equal((await call(`${path}/receipt`, 'customer2')).status, 404);
  assert.equal((await call(`${path}/decision`, 'customer2', 'POST', { accept: true })).status, 404);
});

test('price comparisons require a verified mapping, merchant consent and enough comparable observations', async () => {
  const digits = '20' + Array.from({ length: 10 }, () => Math.floor(Math.random() * 10)).join('');
  const check = [...digits].reverse().reduce((sum, digit, index) => sum + Number(digit) * (index % 2 ? 1 : 3), 0);
  const gtin = digits + (10 - check % 10) % 10;
  const input = { gtin, name: 'Synthetic comparable', packageLabel: '500 g' };
  assert.equal((await call('/admin/advanced/comparables', owner, 'POST', input)).status, 403);
  const comparable = await mutation(await call('/admin/advanced/comparables', 'admin', 'POST', input));
  const verified = await listing<{ id: string; gtin: string }>(await call(`/customer/comparables?gtin=${gtin}`, 'customer'));
  assert.equal(verified.items[0]?.id, comparable.id);
  assert.equal(verified.items[0]?.gtin, gtin.padStart(14, '0'));
  const product = await mutation(await call(`${business}/products`, owner, 'POST', {
    sku: randomUUID(), name: 'Synthetic product', listPriceTiyin: 2000, sharePrices: true,
  }));
  await mutation(await call(`/admin/advanced/products/${product.id}/comparable`, 'admin', 'PUT', { comparableId: comparable.id }), 200);
  const foreign = await mutation(await call(`/business/${foreignMerchantId}/products`, 'manager', 'POST', {
    sku: randomUUID(), name: 'Synthetic product', listPriceTiyin: 1000,
  }));
  assert.equal((await call('/receipts/ingest', owner, 'POST', {
    terminalId, externalSaleId: randomUUID(), occurredAt: new Date().toISOString(), currency: 'UZS',
    totalTiyin: 1500, items: [{ name: 'Synthetic product', productId: foreign.id, quantity: 1, unitPriceTiyin: 1500 }],
  })).status, 404);
  const quoted = `/customer/comparables/${comparable.id}/prices`;
  const date = new Date(Date.now() - 5_000).toISOString();
  const first = await sale({ productId: product.id, date, price: 2000 });
  await claim(first.receiptId);
  await sale({ productId: product.id, date, price: 2500 });
  assert.deepEqual((await body<{ stores: unknown[] }>(await call(quoted, 'customer'))).stores, []);
  await sale({ productId: product.id, date, price: 2300 });
  const report = await body<{ basis: string; stores: Array<{ receiptCount: number; minUnitPriceTiyin: number }> }>(
    await call(quoted, 'customer2'),
  );
  assert.equal(report.basis, 'PILOT_RECEIPT_OBSERVATIONS');
  assert.equal(report.stores[0]?.receiptCount, 3);
  assert.equal(report.stores[0]?.minUnitPriceTiyin, 2000);
  const histories = await listing<{ receiptId: string }>(await call(`/customer/price-history?productId=${product.id}`, 'customer'));
  assert.deepEqual(histories.items.map(({ receiptId }) => receiptId), [first.receiptId]);
  assert.deepEqual((await listing(await call(`/customer/price-history?productId=${product.id}`, 'customer2'))).items, []);
  await mutation(await call(`${business}/products/${product.id}`, owner, 'PATCH', { sharePrices: false }), 200);
  assert.deepEqual((await body<{ stores: unknown[] }>(await call(quoted, 'customer'))).stores, []);
});

test('Telegram queue requires tenant owner opt-in and a delivery is claimed once by competing workers', async () => {
  const path = `${business}/telegram`;
  const config = { period: 'day', date: '2026-06-08' };
  assert.equal((await call(`${path}/deliveries`, owner, 'POST', config)).status, 409);
  assert.equal((await call(`${path}/settings`, 'manager', 'PUT', { enabled: true })).status, 404);
  await mutation(await call(`${path}/settings`, owner, 'PUT', { enabled: true }), 200);
  const settings = await body<{ enabled: boolean; configured: boolean }>(await call(`${path}/settings`, owner));
  assert.equal(settings.enabled, true);
  const key = randomUUID();
  const job = await mutation(await call(`${path}/deliveries`, owner, 'POST', config, key));
  assert.deepEqual(await mutation(await call(`${path}/deliveries`, owner, 'POST', config, key), 200), { id: job.id, replayed: true });
  assert.equal((await call(`${path}/deliveries`, owner, 'POST', config)).status, 409);
  assert.equal((await call(`${path}/deliveries`, 'customer')).status, 404);
  let calls = 0;
  const transport = async (chatId: string, summary: string) => {
    calls++;
    assert.equal(chatId, '-10012345');
    assert.match(summary, /Asia\/Tashkent/);
    assert.ok(!summary.includes('tapora.test') && !summary.includes('Чой'));
    return 'SENT' as const;
  };
  const bindings = { [merchantId]: '-10012345' };
  const sent = await Promise.all([dispatchTelegram(runtimeDb, bindings, transport), dispatchTelegram(runtimeDb, bindings, transport)]);
  assert.equal(calls, 1);
  assert.ok(sent.includes('SENT') && sent.includes(null));
  const listed = await listing<{ id: string; state: string; summary?: string }>(await call(`${path}/deliveries`, owner));
  assert.equal(listed.items.find(({ id }) => id === job.id)?.state, 'SENT');
  assert.equal(listed.items.find(({ id }) => id === job.id)?.summary, undefined);
  const interrupted = await mutation(await call(`${path}/deliveries`, owner, 'POST', { ...config, date: '2026-06-10' }));
  await db.telegramDelivery.update({
    where: { id: interrupted.id }, data: { state: 'SENDING', attemptedAt: new Date(Date.now() - 11 * 60_000) },
  });
  assert.ok(await reconcileTelegram(runtimeDb) > 0);
  assert.equal((await db.telegramDelivery.findUniqueOrThrow({ where: { id: interrupted.id } })).state, 'UNKNOWN');
  assert.equal(await dispatchTelegram(runtimeDb, bindings, transport), null);
  const pending = await mutation(await call(`${path}/deliveries`, owner, 'POST', { ...config, date: '2026-06-09' }));
  await mutation(await call(`${path}/settings`, owner, 'PUT', { enabled: false }), 200);
  assert.equal((await db.telegramDelivery.findUniqueOrThrow({ where: { id: pending.id } })).state, 'CANCELLED');
});

test('pilot offers are explicitly simulated and only active offers are discoverable', async () => {
  const now = Date.now();
  const dates = { startsAt: new Date(now - 60_000).toISOString(), endsAt: new Date(now + 60_000).toISOString() };
  const payload = { title: 'Synthetic offer', description: 'Pilot fixture', ...dates };
  const draft = await mutation(await call(`${business}/offers`, owner, 'POST', payload));
  const live = await mutation(await call(`${business}/offers`, owner, 'POST', { ...payload, active: true }));
  const managed = await listing<{ id: string; simulated: boolean }>(await call(`${business}/offers`, owner));
  assert.deepEqual(managed.items.map((row) => row.id).sort(), [draft.id, live.id].sort());
  const offers = await listing<{ id: string; simulated: boolean }>(await call('/customer/offers', 'customer'));
  assert.ok(!offers.items.some((offer) => offer.id === draft.id));
  assert.equal(offers.items.find((offer) => offer.id === live.id)?.simulated, true);
  await mutation(await call(`${business}/offers/${live.id}`, owner, 'PATCH', { active: false }), 200);
  assert.ok(!(await listing<{ id: string }>(await call('/customer/offers', 'customer'))).items.some((offer) => offer.id === live.id));
});

test('assistant aggregate context is consent-gated, minimal and produces no AI output', async () => {
  const path = '/customer/assistant/context?month=2026-06-01';
  assert.equal((await call(path, 'customer')).status, 403);
  await mutation(await call('/customer/assistant/consent', 'customer', 'PUT', { enabled: true }), 200);
  const consent = await body<{ enabled: boolean; providerConnected: boolean; updatedAt: string }>(await call('/customer/assistant/consent', 'customer'));
  assert.deepEqual([consent.enabled, consent.providerConnected], [true, false]);
  assert.ok(Date.parse(consent.updatedAt) > 0);
  const data = await body<{ providerConnected: boolean; summary: Record<string, number | string> }>(await call(path, 'customer'));
  assert.equal(data.providerConnected, false);
  assert.deepEqual(Object.keys(data.summary).sort(), ['netSpendingTiyin', 'receiptCount']);
  assert.ok(Number(data.summary.receiptCount) >= 3);
  assert.equal((await call(path, 'customer2')).status, 403);
  const tiny = await body<{ summary: null }>(await call('/customer/assistant/context?month=2026-07-01', 'customer'));
  assert.equal(tiny.summary, null);
  await mutation(await call('/customer/assistant/consent', 'customer', 'PUT', { enabled: false }), 200);
  assert.equal((await call(path, 'customer')).status, 403);
});
