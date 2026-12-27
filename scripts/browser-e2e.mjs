import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, devices, webkit } from 'playwright';
import { verifyPremiumLanding } from './landing-browser-check.mjs';
import { verifySignupEmailLimit } from './signup-browser-check.mjs';
import { createDatabase } from '../server/dist/db.js';
import { testAdmin, testIdentity, totp } from '../server/test/admin-auth.ts';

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

async function enrollOwnAuthenticator(browser, profile) {
  const context = await browser.newContext(profile);
  try {
    const page = await context.newPage();
    const identity = await testIdentity({
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
    }, password);
    await page.goto(origin + '/admin/?mfa=setup', { waitUntil: 'domcontentloaded' });
    await ensureEnglish(page);
    const start = button(page, 'Start authenticator setup');
    assert.equal(await start.count(), 0, 'Signed-out visitors cannot access enrollment.');
    await signIn(page, identity.email.split('@')[0]);
    await visible(start);
    async function startEnrollment(control, previousId) {
      const enrolled = page.waitForResponse((response) =>
        new URL(response.url()).pathname === '/auth/v1/factors' && response.request().method() === 'POST');
      const removed = previousId && page.waitForResponse((response) =>
        new URL(response.url()).pathname === '/auth/v1/factors/' + previousId && response.request().method() === 'DELETE');
      await control.click();
      if (removed) assert.ok((await removed).ok(), 'The incomplete factor should be removed.');
      const response = await enrolled;
      assert.ok(response.ok(), 'Synthetic enrollment failed.');
      return response.json();
    }
    const first = await startEnrollment(start);
    const qr = page.getByRole('img', { name: 'Authenticator setup QR code' });
    await visible(qr);
    assert.ok(await qr.evaluate(async (img) => {
      await img.decode();
      return img.src.startsWith('data:image/svg+xml,') && img.naturalWidth > 0;
    }), 'The authenticator QR must decode locally.');

    const verify = button(page, 'Verify code');
    assert.ok(await verify.isDisabled(), 'Incomplete codes cannot be submitted.');
    const now = Date.now();
    const nearCodes = [-2, -1, 0, 1, 2].map((offset) => totp(first.totp.secret, now + offset * 30_000));
    const wrong = Array.from({ length: 6 }, (_, index) => String(index).padStart(6, '0'))
      .find((candidate) => !nearCodes.includes(candidate));
    await label(page, 'Authenticator code').fill(wrong);
    const failed = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/auth/v1/factors/' + first.id + '/verify');
    await verify.click();
    const rejection = await failed;
    assert.equal(rejection.status(), 422);
    await visible(page.getByText(/Could not confirm the authenticator/));
    await visible(qr);

    const second = await startEnrollment(button(page, 'Restart incomplete setup'), first.id);
    assert.notEqual(second.id, first.id);
    await visible(qr);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await visible(start);
    assert.equal(await qr.count(), 0, 'Reload must not restore the private QR.');
    const third = await startEnrollment(start, second.id);
    assert.notEqual(third.id, second.id);
    await visible(qr);
    await label(page, 'Authenticator code').fill(totp(third.totp.secret));
    const verified = page.waitForResponse((reply) =>
      new URL(reply.url()).pathname === '/auth/v1/factors/' + third.id + '/verify');
    await verify.click();
    const verification = await verified;
    assert.ok(verification.ok(), 'The synthetic TOTP code was rejected.');
    const { access_token: accessToken } = await verification.json();
    await visible(page.getByText('Authenticator verified. This session has reached AAL2.', { exact: true }));
    await visible(page.getByText(identity.id, { exact: true }));
    assert.equal(await qr.count(), 0, 'Remove the private QR after verification.');
    const headers = { Authorization: 'Bearer ' + accessToken };
    const me = await fetch(origin + '/api/v1/me', { headers });
    assert.equal(me.status, 200);
    const account = await me.json();
    assert.equal(account.id, identity.id);
    assert.equal(account.isAdmin, false);
    assert.equal((await fetch(origin + '/api/v1/admin/audit', { headers })).status, 403);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await visible(start);
    await start.click();
    await visible(page.getByText('Authenticator verified. This session has reached AAL2.', { exact: true }));
    const { data, error } = await identity.client.auth.getUser(accessToken);
    assert.ok(!error, 'Could not inspect factors after reopening setup.');
    const factors = data.user.factors.filter((factor) => factor.factor_type === 'totp');
    assert.deepEqual(factors.map(({ id, status }) => ({ id, status })), [{ id: third.id, status: 'verified' }]);
    await page.getByRole('link', { name: 'Back to admin sign-in' }).click();
    await visible(page.getByText('Administrator access is required.', { exact: true }));
    console.log('PASS TOTP wrong-code recovery, restart, reload, verified factor retention and unchanged admin authorization');
  } finally {
    await context.close();
  }
}

async function recoveryEmail(email, seen) {
  const mailOrigin = `http://127.0.0.1:${Number(process.env.TAPORA_MAIL_PORT ?? 54324)}`;
  const search = new URL('/api/v1/search', mailOrigin);
  search.searchParams.set('query', `to:${email}`);
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const response = await fetch(search, { signal: AbortSignal.timeout(2_000) });
    assert.ok(response.ok, 'The local Mailpit search failed.');
    const { messages } = await response.json();
    const latest = (messages ?? []).find(({ ID }) => !seen.has(ID));
    if (latest) {
      seen.add(latest.ID);
      const message = await fetch(new URL('/api/v1/message/' + encodeURIComponent(latest.ID), mailOrigin),
        { signal: AbortSignal.timeout(2_000) });
      assert.ok(message.ok, 'The local reset email could not be read.');
      const { HTML } = await message.json();
      const href = HTML.match(/href="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&');
      assert.ok(href, 'The local reset email did not contain a recovery link.');
      const verify = new URL(href);
      assert.equal(verify.origin, new URL(process.env.SUPABASE_URL).origin);
      assert.equal(verify.pathname, '/auth/v1/verify');
      assert.equal(verify.searchParams.get('type'), 'recovery');
      assert.equal(verify.searchParams.get('redirect_to'), origin + '/account/recovery');
      return verify.href;
    }
    await delay(100);
  }
  assert.fail('No reset email was received by local Mailpit.');
}

async function openRecoveryWorkspaceLogin(page, workspace) {
  if (workspace === '/') await button(page, 'Wallet').click();
}

async function requestRecovery(page, workspace, email, seen) {
  await page.goto(origin + workspace);
  await ensureEnglish(page);
  await openRecoveryWorkspaceLogin(page, workspace);
  const form = page.locator('form').filter({ has: label(page, 'Email address') });
  await visible(form);
  await page.getByRole('button', { name: 'Reset', exact: true }).first().click();
  await form.getByLabel('Email address', { exact: true }).fill(email);
  await form.getByRole('button', { name: 'Send reset link', exact: true }).click();
  await visible(page.getByText('Open the link in the browser where you requested it.', { exact: false }));
  return recoveryEmail(email, seen);
}

async function recoveryFlows(browser, device) {
  const authConfig = { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY };
  const fixture = new URL(process.env.TAPORA_RECOVERY_FIXTURE_DATABASE_URL ?? process.env.DATABASE_URL);
  const runtime = new URL(process.env.DATABASE_URL);
  assert.ok(loopback.includes(fixture.hostname) && fixture.port === runtime.port && fixture.pathname === runtime.pathname);
  const db = createDatabase(fixture.href);
  const invalid = 'This link is invalid or expired.';
  const expiryContext = await browser.newContext(device);
  try {
    const expiredIdentity = await testIdentity(authConfig, password);
    const requester = await expiryContext.newPage();
    const expiredLink = await requestRecovery(requester, '/', expiredIdentity.email, new Set());
    assert.match(expiredIdentity.id, /^[a-f0-9-]{36}$/);
    const aged = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-X', '-U', 'tapora', '-d', 'tapora',
      '-v', 'ON_ERROR_STOP=1', '-c', `UPDATE auth.users SET recovery_sent_at = now() - interval '2 days' WHERE id = '${expiredIdentity.id}'::uuid`],
    { encoding: 'utf8', timeout: 10_000 });
    assert.equal(aged.status, 0, 'Could not age the disposable local recovery link.');
    assert.match(aged.stdout, /UPDATE 1/);
    const provider = await fetch(expiredLink, { redirect: 'manual', signal: AbortSignal.timeout(5_000) });
    assert.equal(provider.status, 303, 'GoTrue must redirect an expired email link.');
    const location = new URL(provider.headers.get('location'), expiredLink);
    assert.equal(location.origin, origin, 'GoTrue returned an unexpected recovery origin.');
    assert.equal(location.pathname, '/account/recovery', 'GoTrue did not return the canonical callback.');
    const error = location.searchParams.get('error_code') ?? new URLSearchParams(location.hash.slice(1)).get('error_code');
    assert.equal(error, 'otp_expired', 'GoTrue must reject the deliberately aged email link.');
    await requester.goto(location.href);
    assert.equal(new URL(requester.url()).pathname, '/account/recovery');
    await ensureEnglish(requester);
    await visible(requester.getByText(invalid, { exact: false }));
    assert.equal(new URL(requester.url()).search, '');
    assert.equal(await label(requester, 'New password').count(), 0);
    await requester.goto(origin + '/account/recovery?code=invalid');
    await visible(requester.getByText(invalid, { exact: false }));
  } finally {
    await expiryContext.close();
  }

  try {
    for (const workspace of ['/', '/merchant/', '/cashier/', '/admin/']) {
      const context = await browser.newContext(device);
      try {
        const admin = workspace === '/admin/';
        const identity = admin ? await testAdmin(authConfig, db, password) : await testIdentity(authConfig, password);
        const requester = await context.newPage();
        const link = await requestRecovery(requester, workspace, identity.email, new Set());
        const reset = await context.newPage();
        const callback = await reset.goto(link);
        assert.equal(callback?.status(), 200, 'The recovery callback should serve the customer app.');
        assert.equal(new URL(reset.url()).pathname, '/account/recovery');
        await ensureEnglish(reset);
        if (admin) {
          const factor = label(reset, 'Authenticator code');
          await visible(factor);
          assert.equal(await label(reset, 'New password').count(), 0);
          await factor.fill(identity.authenticatorCode());
          await button(reset, 'Verify code').click();
        }
        const newPassword = `E2e-${crypto.randomUUID()}!aZ9`;
        await visible(label(reset, 'New password'));
        assert.equal(new URL(reset.url()).pathname, '/account/recovery');
        assert.equal(new URL(reset.url()).search + new URL(reset.url()).hash, '');
        await label(reset, 'New password').fill(newPassword);
        await label(reset, 'Confirm new password').fill(newPassword + 'x');
        await button(reset, 'Save').click();
        await visible(reset.getByText('The passwords do not match.', { exact: true }));
        await label(reset, 'Confirm new password').fill(newPassword);
        await button(reset, 'Save').click();
        await reset.waitForURL(origin + workspace);
        assert.equal(await reset.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('tapora-password-recovery'))), false);
        assert.ok((await identity.client.auth.signInWithPassword({ email: identity.email, password })).error,
          'The old password remained usable after recovery.');
        await openRecoveryWorkspaceLogin(reset, workspace);
        const form = reset.locator('form').filter({ has: label(reset, 'Email address') });
        await form.getByLabel('Email address', { exact: true }).fill(identity.email);
        await form.getByLabel('Password', { exact: true }).fill(newPassword);
        await form.getByRole('button', { name: 'Sign in', exact: true }).click();
        await visible(button(reset, 'Sign out'));
        if (admin) {
          const adminStatus = () => reset.evaluate(async () => {
            const { access_token } = JSON.parse(localStorage.getItem('tapora-admin'));
            return (await fetch('/api/v1/admin/pilot/stats', { headers: { Authorization: 'Bearer ' + access_token } })).status;
          });
          await visible(label(reset, 'Authenticator code'));
          assert.equal(await adminStatus(), 403);
          await label(reset, 'Authenticator code').fill(identity.authenticatorCode());
          await button(reset, 'Verify').click();
          await button(reset, 'Merchant').click();
          await visible(reset.getByRole('heading', { name: 'Business applications' }));
          assert.equal(await adminStatus(), 200);
        }
        await requester.goto(link);
        assert.equal(new URL(requester.url()).pathname, '/account/recovery');
        await ensureEnglish(requester);
        await visible(requester.getByText(invalid, { exact: false }));
        assert.equal(await label(requester, 'New password').count(), 0);
        console.log(`PASS ${browser.browserType().name()} password recovery for ${workspace}${admin ? ' with TOTP and post-login MFA enforcement' : ''}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await db.$disconnect();
  }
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
  const [terminal] = await customer.request.get(origin + '/api/v1/terminals', {
    headers: { Authorization: `Bearer ${await cashier.evaluate(() => JSON.parse(localStorage.getItem('tapora-cashier')).access_token)}` },
  }).then((response) => response.json());
  // WebKit reports a fetch cut off by navigation as a page error, so let the wallet finish loading.
  await customer.waitForLoadState('networkidle');
  await customer.goto(`${origin}/tap/${terminal.publicId}`);
  await ensureEnglish(customer);
  await visible(customer.getByText('The cashier has not opened your receipt yet.', { exact: false }));
  await button(customer, 'I have a checkout code').click();
  await visible(label(customer, 'Checkout code'));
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
    // The till has one open sale, so the tap connects without a sale code.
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

async function guestDuringAuthFailure(context, cashier) {
  await button(cashier, 'Record simulated sale').click();
  await visible(button(cashier, 'Generate QR'));
  await button(cashier, 'Generate QR').click();
  await visible(label(cashier, 'Claim link'));
  const customer = await context.newPage();
  try {
    let guestFallback = false;
    await customer.route('**/api/v1/handoffs/*/complete', async (route) => {
      const headers = route.request().headers();
      if (headers.authorization) {
        return route.fulfill({ status: 503, json: { error: {
          code: 'AUTH_UNAVAILABLE', message: 'Synthetic Auth outage.',
        } } });
      }
      guestFallback = true;
      await route.continue();
    });
    await customer.goto(await label(cashier, 'Claim link').inputValue());
    await ensureEnglish(customer);
    await confirmPhone(cashier, customer);
    await visible(customer.getByRole('heading', { name: 'Chorsu Market' }));
    assert.equal(guestFallback, true);
    await visible(customer.getByRole('link', { name: 'Save to Tapora Wallet' }));
  } finally {
    await customer.close();
  }
}

async function recoverCashierSale(context) {
  const page = await context.newPage();
  try {
    await page.goto(origin + '/cashier/');
    await visible(button(page, 'Sign out'));
    const ingestPath = '**/api/v1/receipts/ingest';
    let firstKey;
    let firstPayload;
    let receiptId;
    await page.route(ingestPath, async (route) => {
      firstKey = route.request().headers()['idempotency-key'];
      firstPayload = route.request().postData();
      const saved = await route.fetch();
      assert.equal(saved.status(), 201);
      receiptId = (await saved.json()).receiptId;
      await route.abort();
    }, { times: 1 });
    await button(page, 'Record simulated sale').click();
    await visible(page.getByRole('alert'));
    await page.reload();
    const sync = button(page, 'Sync Outbox');
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(
      (candidate) => candidate.textContent.trim() === 'Sync Outbox' && !candidate.disabled));
    const ack = page.waitForResponse((response) => response.url().endsWith('/api/v1/receipts/ingest'));
    await sync.click();
    const replay = await ack;
    assert.equal(replay.request().headers()['idempotency-key'], firstKey);
    assert.equal(replay.request().postData(), firstPayload);
    assert.equal(replay.status(), 200);
    assert.deepEqual(await replay.json(), { receiptId, created: false, isFiscal: false });
    await visible(page.getByText('The outbox is empty.', { exact: true }));
  } finally {
    await page.close();
  }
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
    await verifyPremiumLanding(browser, origin);
    await verifySignupEmailLimit(browser, origin);
    await enrollOwnAuthenticator(browser, profile);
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
    await guestDuringAuthFailure(context, cashier);
    console.log('PASS confirmed guest receipt remains available during optional Auth failure');
    await recoverCashierSale(context);
    console.log('PASS cashier reload recovers an unacknowledged online sale with its original key');
    await syncOffline(context);
    console.log('PASS offline queue with lost acknowledgement and identical replay');
    await recoveryFlows(browser, profile);
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser.close();
  }
} finally {
  if (server.exitCode === null && server.signalCode === null) server.kill();
  await stopped;
}
