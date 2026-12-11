import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { chromium, devices, webkit } from 'playwright';
import { createDemoMarket } from '../server/dist/demo-market.js';

const server = createServer();
await once(server.listen(0, '127.0.0.1'), 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const operatorKey = randomBytes(32).toString('base64url');
server.on('request', createDemoMarket({ origin, operatorKey }));
const button = (page, name) => page.getByRole('button', { name, exact: true });
const visible = (locator) => locator.waitFor({ timeout: 15_000, state: 'visible' });

async function language(page) {
  await button(page, 'EN').click();
}

async function run(browser, profile) {
  const staff = await browser.newContext({ viewport: { width: 1350, height: 900 } });
  const customer = await browser.newContext(profile);
  try {
    const cashier = await staff.newPage();
    const phone = await customer.newPage();
    await cashier.goto(origin + '/demo-pos');
    assert.equal(await cashier.evaluate(() => document.documentElement.lang), 'uz');
    await language(cashier);
    await visible(cashier.getByRole('heading', { name: 'Product catalog' }));
    assert.equal(await cashier.locator('.product').count(), 24);
    await cashier.getByRole('searchbox', { name: 'Search products' }).fill('mineral');
    assert.equal(await cashier.locator('.product').count(), 1);
    await button(cashier, 'Add Mineral water').click();
    await button(cashier, 'Add Mineral water').first().click();
    await button(cashier, 'Decrease Mineral water').click();
    assert.match(await cashier.locator('.grand').innerText(), /4[\s,]?500/);
    await button(cashier, 'Checkout').click();
    await cashier.getByLabel('Demo operator key').fill(operatorKey);
    await button(cashier, 'Unlock demo checkout').click();
    await cashier.getByRole('radio', { name: 'Bank card' }).check();
    await button(cashier, 'Simulate payment').click();
    await visible(cashier.getByText('DEMO — NOT A FISCAL RECEIPT'));
    await visible(button(cashier, 'Send via NFC'));
    await button(cashier, 'Send via NFC').click();
    await visible(cashier.getByRole('heading', { name: 'Waiting for customer' }));
    await visible(cashier.getByRole('img', { name: 'Or scan the QR code' }));
    assert.equal(await cashier.getByRole('img', { name: 'Or scan the QR code' }).evaluate(async (image) => {
      await image.decode();
      return image.naturalWidth;
    }), 330);

    await phone.goto(origin + '/demo-pos/tap/demo-terminal');
    await language(phone);
    const saleCode = (await cashier.locator('.pair-code').innerText()).trim();
    await phone.getByLabel('Checkout code', { exact: true }).fill(saleCode);
    await button(phone, 'Connect for receipt').click();
    await visible(phone.getByText('Show this code to the cashier.'));
    const check = (await phone.locator('.pair-code').innerText()).trim();
    assert.equal(await phone.getByText('Mineral water').count(), 0);
    await cashier.getByLabel('Phone confirmation code').fill(check);
    await button(cashier, 'Confirm phone').click();
    await visible(phone.getByRole('heading', { name: 'Tapora Market' }));
    await visible(phone.getByText('Mineral water', { exact: true }));
    await visible(phone.getByText('Bank card', { exact: true }));
    await visible(cashier.getByRole('heading', { name: 'Receipt received' }));
    const download = phone.waitForEvent('download');
    await phone.getByRole('link', { name: 'Download demo receipt' }).click();
    assert.match((await download).suggestedFilename(), /^tapora-demo-.*\.pdf$/);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    await button(cashier, 'Start new demo').click();
    await button(cashier, 'Add Mineral water').click();
    await button(cashier, 'Checkout').click();
    await button(cashier, 'Simulate payment').click();
    await button(cashier, 'Send via NFC').click();
    const link = await cashier.getByRole('link', { name: 'Open on phone' }).getAttribute('href');
    assert.ok(link?.startsWith(origin + '/demo-pos/receive#code='));
    await phone.goto(link);
    await button(phone, 'Connect for receipt').click();
    await visible(phone.getByText('Show this code to the cashier.'));
    assert.equal(new URL(phone.url()).hash, '');
    await cashier.getByLabel('Phone confirmation code').fill((await phone.locator('.pair-code').innerText()).trim());
    await button(cashier, 'Confirm phone').click();
    await visible(cashier.getByRole('heading', { name: 'Receipt received' }));
    await button(cashier, 'Demo activity').click();
    assert.equal(await cashier.locator('.stats article').filter({ hasText: 'NFC claims' }).locator('strong').innerText(), '1');
    assert.equal(await cashier.locator('.stats article').filter({ hasText: 'QR claims' }).locator('strong').innerText(), '1');
    cashier.once('dialog', (dialog) => void dialog.accept());
    await button(cashier, 'Reset demo session').click();
    await visible(cashier.locator('.stats article').filter({ hasText: 'Delivered' }).getByText('0', { exact: true }));
    console.log('PASS', browser.browserType().name(), 'demo checkout, mobile NFC URL, QR, PDF, metrics and reset');
  } finally {
    await customer.close();
    await staff.close();
  }
}

try {
  const engines = [
    ['chromium', chromium, devices['Pixel 7'], process.env.TAPORA_CHROMIUM_PATH],
    ['webkit', webkit, devices['iPhone 13'], undefined],
  ];
  for (const [name, engine, profile, executablePath] of engines) {
    if (process.env.TAPORA_DEMO_BROWSER && process.env.TAPORA_DEMO_BROWSER !== name) continue;
    const browser = await engine.launch({ executablePath });
    try { await run(browser, profile); } finally { await browser.close(); }
  }
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
