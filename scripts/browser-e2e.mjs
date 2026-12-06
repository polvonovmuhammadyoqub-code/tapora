import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, devices, webkit } from 'playwright';

const port = Number(process.env.TAPORA_E2E_PORT ?? 3200);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
const origin = `http://localhost:${port}`;
const password = process.env.LOCAL_DEMO_PASSWORD;
const terminalKey = process.env.LOCAL_TERMINAL_KEY;
const loopback = ['localhost', '127.0.0.1', '[::1]'];
assert.ok(password && terminalKey && loopback.includes(new URL(process.env.DATABASE_URL).hostname)
  && loopback.includes(new URL(process.env.SUPABASE_URL).hostname), 'Use the seeded local Compose stack.');

const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, NODE_ENV: 'test', PORT: String(port), APP_ORIGIN: origin }, stdio: 'inherit',
});
const stopped = once(server, 'exit');
const visible = (item) => item.waitFor({ state: 'visible', timeout: 12_000 });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const label = (page, name) => page.getByLabel(name, { exact: true });

async function ensureEnglish(page) {
  const lang = await page.evaluate(() => document.documentElement.lang);
  if (lang !== 'en') {
    await button(page, 'EN').first().click();
  }
}

async function signIn(page, user) {
  await ensureEnglish(page);
  const form = page.locator('form').filter({ has: label(page, 'Email address') });
  await form.getByLabel('Email address', { exact: true }).fill(`${user}@tapora.test`);
  await form.getByLabel('Password', { exact: true }).fill(password);
  await form.getByRole('button', { name: 'Sign in', exact: true }).click();
  await visible(button(page, 'Sign out'));
}

async function checkHomeScreenIcons(context) {
  const page = await context.newPage();
  await page.goto(origin);
  assert.equal(await page.title(), 'Tapora');
  const link = (rel) => page.locator(`head link[rel="${rel}"]`).getAttribute('href');
  const manifestUrl = new URL(await link('manifest'), origin);
  const manifestResponse = await page.request.get(manifestUrl.href);
  assert.equal(manifestResponse.status(), 200);
  assert.match(manifestResponse.headers()['content-type'], /^application\/manifest\+json\b/);
  const manifest = await manifestResponse.json();
  assert.equal(manifest.name, 'Tapora');
  assert.equal(manifest.short_name, 'Tapora');
  assert.equal(manifest.display, 'standalone');
  assert.deepEqual(manifest.icons.map((icon) => icon.sizes), ['192x192', '512x512']);

  const apple = page.locator('head link[rel="apple-touch-icon"]');
  assert.equal(await apple.getAttribute('sizes'), '180x180');
  const images = [
    { src: await link('icon'), type: /^image\/(vnd\.microsoft\.icon|x-icon)\b/, size: null },
    { src: await apple.getAttribute('href'), type: /^image\/png\b/, size: 180 },
    ...manifest.icons.map((icon) => ({ src: icon.src, type: /^image\/png\b/, size: Number(icon.sizes.split('x')[0]) })),
  ];
  const version = manifestUrl.searchParams.get('v');
  assert.ok(version);
  for (const { src, type, size } of images) {
    const url = new URL(src, origin);
    assert.equal(url.searchParams.get('v'), version);
    const response = await page.request.get(url.href);
    assert.equal(response.status(), 200);
    assert.match(response.headers()['content-type'], type);
    assert.equal(response.headers()['cache-control'], 'no-cache');
    const [width, height] = await page.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }, url.href);
    assert.equal(width, height);
    assert.ok(width > 0);
    if (size !== null) assert.equal(width, size);
  }
  await page.close();
}

async function confirmPhone(cashier, customer) {
  const display = customer.getByRole('status').locator('strong');
  await visible(display);
  const code = await display.textContent();
  assert.match(code, /^\d{8}$/);
  const field = label(cashier, 'Phone confirmation code');
  await visible(field);
  await field.fill(code);
  const started = performance.now();
  await button(cashier, 'Confirm').click();
  return started;
}

async function receiptWallet(context, cashier) {
  await button(cashier, 'Record simulated sale').click();
  await visible(button(cashier, 'Generate QR'));
  await button(cashier, 'Generate QR').click();
  const qr = cashier.getByRole('img', { name: 'Scan to claim this receipt' });
  await visible(qr);
  await cashier.waitForFunction(() => document.querySelector('img')?.naturalWidth > 0);
  const customer = await context.newPage();
  await customer.goto(await label(cashier, 'Claim link').inputValue());
  await ensureEnglish(customer);
  assert.equal(await customer.getByText('Non bread', { exact: true }).count(), 0);
  const guestStart = await confirmPhone(cashier, customer);
  await visible(customer.getByRole('heading', { name: 'Chorsu Market' }));
  console.log(`Warm browser confirmation to guest display: ${Math.round(performance.now() - guestStart)}ms`);
  assert.equal(new URL(customer.url()).hash, '');
  await visible(customer.getByText('Non-fiscal', { exact: true }));
  await visible(customer.getByText('Non bread', { exact: true }));
  const download = customer.waitForEvent('download');
  await customer.getByRole('link', { name: 'Download PDF', exact: true }).click();
  assert.equal((await download).suggestedFilename(), 'tapora-receipt.pdf');
  await customer.reload();
  await visible(customer.getByText('Non bread', { exact: true }));
  await customer.getByRole('link', { name: 'Save to Tapora Wallet', exact: true }).click();
  await signIn(customer, 'customer2');
  await customer.waitForURL('**/receipt/*');
  await visible(customer.getByRole('heading', { name: 'Chorsu Market' }));
  const receiptId = new URL(customer.url()).pathname.split('/').at(-1);
  await customer.getByRole('link', { name: '← All receipts' }).click();
  await visible(customer.locator(`a[href="/receipt/${receiptId}"]`));
  assert.equal(await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  return customer;
}

async function checkNfc(cashier, customer) {
  let permanentUrl;
  for (let i = 0; i < 2; i++) {
    await button(cashier, 'Record simulated sale').click();
    await visible(button(cashier, 'Create NFC pairing'));
    await button(cashier, 'Create NFC pairing').click();
    const input = label(cashier, 'Permanent NFC link');
    await visible(input);
    const url = await input.inputValue();
    assert.match(new URL(url).pathname, /^\/tap\/[a-f0-9-]{36}$/);
    if (permanentUrl) assert.equal(url, permanentUrl);
    permanentUrl = url;
    await customer.goto(url);
    await ensureEnglish(customer);
    assert.equal(await customer.getByText('Non bread', { exact: true }).count(), 0);
    const code = (await cashier.getByText('Checkout code', { exact: false }).locator('strong').textContent()).trim();
    await label(customer, 'Checkout code').fill(code);
    await button(customer, 'Get receipt').click();
    await confirmPhone(cashier, customer);
    await customer.waitForURL('**/receipt/*');
    await visible(customer.getByRole('heading', { name: 'Chorsu Market' }));
  }
}

async function merchantAnalytics(context) {
  const page = await context.newPage();
  await page.goto(origin + '/merchant/');
  await signIn(page, 'owner');
  await visible(page.getByRole('heading', { name: 'Recent receipts' }));
  await visible(page.getByText('Claimed', { exact: true }).first());
  const report = await page.evaluate(async () => {
    const session = JSON.parse(localStorage.getItem('tapora-merchant'));
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
    const date = ['year', 'month', 'day'].map((part) => parts.find(({ type }) => type === part).value).join('-');
    const merchant = 'b61b99e5-d721-475d-a8a6-aa984e88a001';
    const response = await fetch(`/api/v1/business/${merchant}/analytics?period=day&date=${date}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (!response.ok) throw new Error(`Merchant report returned ${response.status}`);
    return response.json();
  });
  assert.equal(report.timezone, 'Asia/Tashkent');
  assert.ok(report.transactionCount >= 1 && BigInt(report.revenueTiyin) >= 3_800_000n);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
}

async function syncOffline(context) {
  const page = await context.newPage();
  await page.goto(origin + '/agent/');
  await ensureEnglish(page);
  async function connect() {
    await label(page, 'Terminal credential').fill(terminalKey);
    await button(page, 'Connect terminal').click();
    await visible(page.getByRole('heading', { name: 'Register 01' }));
  }
  await connect();
  await context.setOffline(true);
  await button(page, 'Queue simulated sale').click();
  await visible(page.getByText('Queued', { exact: true }));
  await context.setOffline(false);
  await page.reload();
  await ensureEnglish(page);
  await connect();
  await visible(page.getByText('Queued', { exact: true }));
  const ingestPath = '**/api/v1/receipts/ingest';
  let firstReceipt;
  let firstKey;
  let firstPayload;
  await page.route(ingestPath, async (route) => {
    firstKey = route.request().headers()['idempotency-key'];
    firstPayload = route.request().postData();
    const response = await route.fetch();
    assert.equal(response.status(), 201);
    firstReceipt = (await response.json()).receiptId;
    await route.abort();
  }, { times: 1 });
  await button(page, 'Sync queued sales').click();
  await visible(page.getByRole('alert'));
  await visible(page.getByText('Queued', { exact: true }));
  const replayed = page.waitForResponse((response) => response.url().endsWith('/api/v1/receipts/ingest'));
  await button(page, 'Sync queued sales').click();
  const retry = await replayed;
  assert.equal(retry.status(), 200);
  assert.equal(retry.request().headers()['idempotency-key'], firstKey);
  assert.equal(retry.request().postData(), firstPayload);
  assert.deepEqual(await retry.json(), { receiptId: firstReceipt, created: false, isFiscal: false });
  await visible(page.getByText('The outbox is empty.', { exact: true }));
}

try {
  const timeout = Date.now() + 20_000;
  let ready = false;
  while (Date.now() < timeout && server.exitCode === null) {
    ready = await fetch(origin + '/healthz').then((r) => r.ok).catch(() => false);
    if (ready) break;
    await delay(250);
  }
  assert.ok(ready, 'TAPORA did not become ready. Build, migrate and seed first.');
  const browser = process.env.TAPORA_E2E_WEBKIT === '1'
    ? await webkit.launch()
    : await chromium.launch({ executablePath: process.env.TAPORA_CHROMIUM_PATH });
  const profile = browser.browserType().name() === 'webkit' ? devices['iPhone 13'] : devices['Pixel 7'];
  const context = await browser.newContext(profile);
  const pageErrors = [];
  context.on('page', (page) => page.on('pageerror', (error) => pageErrors.push(error.name)));
  try {
    await checkHomeScreenIcons(context);
    console.log('PASS Tapora home screen metadata and icon image decoding');
    const cashier = await context.newPage();
    await cashier.goto(origin + '/cashier/');
    assert.equal(await cashier.evaluate(() => document.documentElement.lang), 'uz');
    await signIn(cashier, 'cashier');
    const customer = await receiptWallet(context, cashier);
    console.log('PASS mobile QR sale, claim, wallet and receipt PDF');
    await checkNfc(cashier, customer);
    console.log('PASS static NFC landing and transaction pairing');
    await merchantAnalytics(context);
    console.log('PASS merchant receipt and analytics from browser session');
    await syncOffline(context);
    console.log('PASS offline queue with lost acknowledgement and identical replay');
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser.close();
  }
} finally {
  if (server.exitCode === null && server.signalCode === null) server.kill();
  await stopped;
}
