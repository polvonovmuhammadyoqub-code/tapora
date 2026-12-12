import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, devices, webkit } from 'playwright';
import { simulatedSale } from '@tapora/shared';
import { syntheticChat, telegramFixture } from '../server/test/telegram-fixture.ts';

const useWebKit = process.env.TAPORA_E2E_WEBKIT === '1';
const desktop = process.env.TAPORA_TELEGRAM_E2E_DESKTOP === '1';
const port = Number(process.env.TAPORA_TELEGRAM_E2E_PORT ?? 3282);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
// Exercise the Site URL fallback on Safari and the normal callback on Chromium.
const fixture = await telegramFixture(port, useWebKit);
let browser;
try {
  const { api, ownerDb, origin, messages, documents, webhook } = fixture;
  const merchant = await ownerDb.merchant.create({ data: { name: 'Telegram browser test shop' } });
  const store = await ownerDb.store.create({ data: { name: 'Telegram browser branch', merchantId: merchant.id } });
  const terminal = await ownerDb.terminal.create({
    data: { name: 'Telegram browser register', merchantId: merchant.id, storeId: store.id },
  });
  const cashier = await ownerDb.user.create({ data: { id: randomUUID() } });
  await ownerDb.staffMembership.create({
    data: { userId: cashier.id, merchantId: merchant.id, role: 'CASHIER', storeId: store.id },
  });
  const cashierToken = fixture.sessionFor({ id: cashier.id, email: 'telegram-browser-cashier@tapora.test' });

  const key = randomUUID();
  const recorded = await api('/receipts/ingest', {
    token: cashierToken, key, body: simulatedSale(terminal.id, key),
  });
  assert.equal(recorded.status, 201);
  const { receiptId } = await recorded.json();
  const channel = useWebKit ? 'NFC' : 'QR';
  const handoff = await api(`/staff/receipts/${receiptId}/pairings`, { token: cashierToken, body: {} });
  assert.equal(handoff.status, 201);
  const pairing = await handoff.json();

  browser = useWebKit ? await webkit.launch()
    : await chromium.launch({ executablePath: process.env.TAPORA_CHROMIUM_PATH });
  const profile = desktop ? { viewport: { width: 1440, height: 920 } } : devices[useWebKit ? 'iPhone 13' : 'Pixel 7'];
  const context = await browser.newContext(profile);
  context.setDefaultTimeout(15_000);
  await context.addInitScript(() => { localStorage.setItem('tapora-lang', 'en'); });
  const customer = await context.newPage();
  const errors = [];
  customer.on('pageerror', (error) => errors.push(error.name));
  await customer.goto(channel === 'NFC' ? pairing.nfcUrl : pairing.qrUrl);
  if (channel === 'NFC') {
    await customer.getByLabel('Checkout code').fill(pairing.code);
    await customer.getByRole('button', { name: 'Get receipt', exact: true }).click();
  }
  await customer.waitForURL(`**/handoff/${pairing.id}`);
  assert.equal(new URL(customer.url()).hash, '');
  const display = customer.getByRole('status').locator('strong');
  await display.waitFor();
  const checkCode = await display.textContent();
  assert.equal((await api(`/staff/pairings/${pairing.id}/confirm`, { token: cashierToken, body: { checkCode } })).status, 200);
  await customer.getByRole('heading', { name: merchant.name }).waitFor({ state: 'visible' });
  const wallet = customer.getByRole('link', { name: 'Save to Tapora Wallet', exact: true });
  await wallet.click();
  await customer.getByRole('button', { name: 'Sign in or register' }).click();
  const openBot = customer.getByRole('link', { name: 'Open Telegram bot' });
  await openBot.waitFor({ state: 'visible' });
  const botLink = new URL(await openBot.getAttribute('href'));
  assert.equal(botLink.hostname, 't.me');
  assert.equal(botLink.pathname, '/TaporaFixtureBot');
  const chatId = syntheticChat();
  assert.equal((await webhook(chatId, `/start ${botLink.searchParams.get('start')}`)).status, 204);
  const otp = messages.findLast((entry) => entry.chatId === chatId)?.text.match(/\b\d{6}\b/)?.[0];
  assert.ok(otp);
  await customer.getByLabel('Six-digit Telegram code').fill(otp);
  await customer.getByRole('button', { name: 'Verify code', exact: true }).click();
  await customer.getByRole('heading', { name: merchant.name }).waitFor({ state: 'visible' });
  assert.match(customer.url(), new RegExp(`/receipt/${receiptId}import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, devices, webkit } from 'playwright';
import { simulatedSale } from '@tapora/shared';
import { syntheticChat, telegramFixture } from '../server/test/telegram-fixture.ts';

const useWebKit = process.env.TAPORA_E2E_WEBKIT === '1';
const desktop = process.env.TAPORA_TELEGRAM_E2E_DESKTOP === '1';
const port = Number(process.env.TAPORA_TELEGRAM_E2E_PORT ?? 3282);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
// Exercise the Site URL fallback on Safari and the normal callback on Chromium.
const fixture = await telegramFixture(port, useWebKit);
let browser;
try {
  const { api, ownerDb, origin, messages, documents, webhook } = fixture;
  const merchant = await ownerDb.merchant.create({ data: { name: 'Telegram browser test shop' } });
  const store = await ownerDb.store.create({ data: { name: 'Telegram browser branch', merchantId: merchant.id } });
  const terminal = await ownerDb.terminal.create({
    data: { name: 'Telegram browser register', merchantId: merchant.id, storeId: store.id },
  });
  const cashier = await ownerDb.user.create({ data: { id: randomUUID() } });
  await ownerDb.staffMembership.create({
    data: { userId: cashier.id, merchantId: merchant.id, role: 'CASHIER', storeId: store.id },
  });
  const cashierToken = fixture.sessionFor({ id: cashier.id, email: 'telegram-browser-cashier@tapora.test' });

  const key = randomUUID();
  const recorded = await api('/receipts/ingest', {
    token: cashierToken, key, body: simulatedSale(terminal.id, key),
  });
  assert.equal(recorded.status, 201);
  const { receiptId } = await recorded.json();
  const channel = useWebKit ? 'NFC' : 'QR';
  const handoff = await api(`/staff/receipts/${receiptId}/pairings`, { token: cashierToken, body: {} });
  assert.equal(handoff.status, 201);
  const pairing = await handoff.json();

  browser = useWebKit ? await webkit.launch()
    : await chromium.launch({ executablePath: process.env.TAPORA_CHROMIUM_PATH });
  const profile = desktop ? { viewport: { width: 1440, height: 920 } } : devices[useWebKit ? 'iPhone 13' : 'Pixel 7'];
  const context = await browser.newContext(profile);
  context.setDefaultTimeout(15_000);
  await context.addInitScript(() => { localStorage.setItem('tapora-lang', 'en'); });
  const customer = await context.newPage();
  const errors = [];
  customer.on('pageerror', (error) => errors.push(error.name));
  await customer.goto(channel === 'NFC' ? pairing.nfcUrl : pairing.qrUrl);
  if (channel === 'NFC') {
    await customer.getByLabel('Checkout code').fill(pairing.code);
    await customer.getByRole('button', { name: 'Get receipt', exact: true }).click();
  }
  await customer.waitForURL(`**/handoff/${pairing.id}`);
  assert.equal(new URL(customer.url()).hash, '');
  const display = customer.getByRole('status').locator('strong');
  await display.waitFor();
  const checkCode = await display.textContent();
  assert.equal((await api(`/staff/pairings/${pairing.id}/confirm`, { token: cashierToken, body: { checkCode } })).status, 200);
  await customer.getByRole('heading', { name: merchant.name }).waitFor({ state: 'visible' });
  const wallet = customer.getByRole('link', { name: 'Save to Tapora Wallet', exact: true });
  await wallet.click();
  await customer.getByRole('button', { name: 'Sign in or register' }).click();
  const openBot = customer.getByRole('link', { name: 'Open Telegram bot' });
  await openBot.waitFor({ state: 'visible' });
  const botLink = new URL(await openBot.getAttribute('href'));
  assert.equal(botLink.hostname, 't.me');
  assert.equal(botLink.pathname, '/TaporaFixtureBot');
  const chatId = syntheticChat();
  assert.equal((await webhook(chatId, `/start ${botLink.searchParams.get('start')}`)).status, 204);
  const otp = messages.findLast((entry) => entry.chatId === chatId)?.text.match(/\b\d{6}\b/)?.[0];
  assert.ok(otp);
  await customer.getByLabel('Six-digit Telegram code').fill(otp);
  await customer.getByRole('button', { name: 'Verify code', exact: true }).click();
  await customer.getByRole('heading', { name: merchant.name }).waitFor({ state: 'visible' });
));
  assert.equal(await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await customer.reload();
  await customer.getByRole('heading', { name: merchant.name }).waitFor({ state: 'visible' });
  assert.match(customer.url(), new RegExp(`/receipt/${receiptId}import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, devices, webkit } from 'playwright';
import { simulatedSale } from '@tapora/shared';
import { syntheticChat, telegramFixture } from '../server/test/telegram-fixture.ts';

const useWebKit = process.env.TAPORA_E2E_WEBKIT === '1';
const desktop = process.env.TAPORA_TELEGRAM_E2E_DESKTOP === '1';
const port = Number(process.env.TAPORA_TELEGRAM_E2E_PORT ?? 3282);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
// Exercise the Site URL fallback on Safari and the normal callback on Chromium.
const fixture = await telegramFixture(port, useWebKit);
let browser;
try {
  const { api, ownerDb, origin, messages, documents, webhook } = fixture;
  const merchant = await ownerDb.merchant.create({ data: { name: 'Telegram browser test shop' } });
  const store = await ownerDb.store.create({ data: { name: 'Telegram browser branch', merchantId: merchant.id } });
  const terminal = await ownerDb.terminal.create({
    data: { name: 'Telegram browser register', merchantId: merchant.id, storeId: store.id },
  });
  const cashier = await ownerDb.user.create({ data: { id: randomUUID() } });
  await ownerDb.staffMembership.create({
    data: { userId: cashier.id, merchantId: merchant.id, role: 'CASHIER', storeId: store.id },
  });
  const cashierToken = fixture.sessionFor({ id: cashier.id, email: 'telegram-browser-cashier@tapora.test' });

  const key = randomUUID();
  const recorded = await api('/receipts/ingest', {
    token: cashierToken, key, body: simulatedSale(terminal.id, key),
  });
  assert.equal(recorded.status, 201);
  const { receiptId } = await recorded.json();
  const channel = useWebKit ? 'NFC' : 'QR';
  const handoff = await api(`/staff/receipts/${receiptId}/pairings`, { token: cashierToken, body: {} });
  assert.equal(handoff.status, 201);
  const pairing = await handoff.json();

  browser = useWebKit ? await webkit.launch()
    : await chromium.launch({ executablePath: process.env.TAPORA_CHROMIUM_PATH });
  const profile = desktop ? { viewport: { width: 1440, height: 920 } } : devices[useWebKit ? 'iPhone 13' : 'Pixel 7'];
  const context = await browser.newContext(profile);
  context.setDefaultTimeout(15_000);
  await context.addInitScript(() => { localStorage.setItem('tapora-lang', 'en'); });
  const customer = await context.newPage();
  const errors = [];
  customer.on('pageerror', (error) => errors.push(error.name));
  await customer.goto(channel === 'NFC' ? pairing.nfcUrl : pairing.qrUrl);
  if (channel === 'NFC') {
    await customer.getByLabel('Checkout code').fill(pairing.code);
    await customer.getByRole('button', { name: 'Get receipt', exact: true }).click();
  }
  await customer.waitForURL(`**/handoff/${pairing.id}`);
  assert.equal(new URL(customer.url()).hash, '');
  const display = customer.getByRole('status').locator('strong');
  await display.waitFor();
  const checkCode = await display.textContent();
  assert.equal((await api(`/staff/pairings/${pairing.id}/confirm`, { token: cashierToken, body: { checkCode } })).status, 200);
  await customer.getByRole('heading', { name: merchant.name }).waitFor({ state: 'visible' });
  const wallet = customer.getByRole('link', { name: 'Save to Tapora Wallet', exact: true });
  await wallet.click();
  await customer.getByRole('button', { name: 'Sign in or register' }).click();
  const openBot = customer.getByRole('link', { name: 'Open Telegram bot' });
  await openBot.waitFor({ state: 'visible' });
  const botLink = new URL(await openBot.getAttribute('href'));
  assert.equal(botLink.hostname, 't.me');
  assert.equal(botLink.pathname, '/TaporaFixtureBot');
  const chatId = syntheticChat();
  assert.equal((await webhook(chatId, `/start ${botLink.searchParams.get('start')}`)).status, 204);
  const otp = messages.findLast((entry) => entry.chatId === chatId)?.text.match(/\b\d{6}\b/)?.[0];
  assert.ok(otp);
  await customer.getByLabel('Six-digit Telegram code').fill(otp);
  await customer.getByRole('button', { name: 'Verify code', exact: true }).click();
  await customer.getByRole('heading', { name: merchant.name }).waitFor({ state: 'visible' });
));

  const deliveryPath = `/staff/pairings/${pairing.id}`;
  const pending = await api(deliveryPath, { token: cashierToken });
  assert.equal((await pending.json()).telegramDelivery, 'PENDING');
  await fixture.drain();
  const delivered = await api(deliveryPath, { token: cashierToken });
  assert.equal((await delivered.json()).telegramDelivery, 'SENT');
  const notice = messages.findLast((entry) => entry.chatId === chatId && entry.keyboard?.[0]?.[0]?.url);
  assert.ok(notice);
  const secureLink = notice.keyboard[0][0].url;
  assert.equal(new URL(secureLink).origin, origin);
  await customer.goto(secureLink);
  await customer.getByRole('heading', { name: merchant.name }).waitFor({ state: 'visible' });
  assert.match(customer.url(), new RegExp(`/receipt/${receiptId}$`));

  assert.equal((await webhook(chatId, '/receipts')).status, 204);
  assert.equal(messages.at(-1).keyboard[0][0].callback_data, `r:${receiptId}`);
  assert.equal((await webhook(chatId, `r:${receiptId}`, { callback: true })).status, 204);
  assert.match(messages.at(-1).text, /Non bread × 2/);
  assert.equal((await webhook(chatId, `p:${receiptId}`, { callback: true })).status, 204);
  assert.ok(documents.some((document) => document.chatId === chatId && document.pdf.subarray(0, 5).toString() === '%PDF-'));
  assert.deepEqual(errors, []);
  console.log(`PASS ${browser.browserType().name()} ${desktop ? 'desktop' : 'mobile'} ${channel} claim, Telegram OTP, wallet, notification, expiring link and bot PDF (mocked Telegram and OAuth broker)`);
} finally {
  if (browser) await browser.close();
  await fixture.close();
}
