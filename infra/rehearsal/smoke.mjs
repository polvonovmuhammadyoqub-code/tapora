import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const origin = 'https://rehearsal.tapora.test';
const service = 'http://127.0.0.1:10000';
const browser = await chromium.launch(process.env.TAPORA_CHROMIUM_PATH
  ? { executablePath: process.env.TAPORA_CHROMIUM_PATH } : {});
const label = (page, text) => page.getByLabel(text, { exact: true });
const button = (page, text) => page.getByRole('button', { name: text, exact: true });

async function newScreen() {
  const context = await browser.newContext({ acceptDownloads: true });
  await context.route(origin + '/**', async (route) => {
    const url = new URL(route.request().url());
    const headers = await route.request().allHeaders();
    const response = await route.fetch({
      url: service + url.pathname + url.search, headers, maxRedirects: 0,
    });
    await route.fulfill({ response });
  });
  const page = await context.newPage();
  await page.goto(origin);
  await label(page, 'Rehearsal access code').fill('synthetic-ci-gate-example-123');
  await button(page, 'Enter').click();
  return page;
}

async function signIn(page, path, email) {
  await page.goto(origin + path);
  await button(page, 'EN').first().click();
  await label(page,'Email address').fill(email + '@tapora.test');
  await label(page,'Password').fill('synthetic-ci-account-example-456');
  await button(page,'Sign in').click();
}

async function confirm(cashier, guest) {
  const code = await guest.getByRole('status').locator('strong').textContent();
  assert.match(code, /^\d{8}$/);
  assert.equal(await guest.getByText('Non bread', { exact: true }).count(), 0);
  await label(cashier, 'Phone confirmation code').fill(code);
  await button(cashier,'Confirm').click();
  await guest.getByRole('heading', { name: 'Chorsu Market' }).waitFor();
}

try {
  assert.equal((await fetch(service + '/api/v1/config')).status, 401);
  assert.equal((await fetch(service + '/auth/v1/token')).status, 401);
  const cashier = await newScreen();
  await signIn(cashier,'/cashier/','cashier');
  await button(cashier,'Record simulated sale').click();
  await button(cashier,'Generate QR').click();
  const guest = await newScreen();
  await guest.goto(await label(cashier,'Claim link').inputValue());
  await button(guest,'EN').first().click();
  await confirm(cashier, guest);
  const download = guest.waitForEvent('download');
  await guest.getByRole('link', { name: 'Download PDF' }).click();
  assert.equal((await download).suggestedFilename(), 'tapora-receipt.pdf');

  await button(cashier,'Record simulated sale').click();
  await button(cashier,'Create NFC pairing').click();
  await guest.goto(await label(cashier,'Permanent NFC link').inputValue());
  const checkout = await cashier.getByText('Checkout code', { exact: false }).locator('strong').textContent();
  await label(guest,'Checkout code').fill(checkout.trim());
  await button(guest,'Get receipt').click();
  await confirm(cashier,guest);

  const merchant = await newScreen();
  await signIn(merchant,'/merchant/','owner');
  await merchant.getByText('Chorsu Market', { exact: true }).first().waitFor();
  console.log('PASS isolated access gate, cashier QR, NFC confirmation, guest PDF and merchant workspace.');
} finally {
  await browser.close();
}
