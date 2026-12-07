import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { simulatedSale, type ClaimChannel, type TelegramPreferences } from '@tapora/shared';
import { dispatchNotice, queueScheduledNotices, reconcileNotices } from '../src/telegram/notices.js';
import { botCopy, tashkentDay } from '../src/telegram/locale.js';
import { randomSecret, syntheticChat, telegramFixture } from './telegram-fixture.js';

type Actor = { id: string; token: string };
let fx: Awaited<ReturnType<typeof telegramFixture>>;
let cashier: Actor;
let manager: Actor;
let admin: Actor;
let merchantId: string;
let terminalId: string;

before(async () => {
  fx = await telegramFixture(3_281);
  const db = fx.ownerDb;
  cashier = newActor('cashier');
  manager = newActor('manager');
  admin = newActor('admin');
  admin.token = fx.sessionFor({ id: admin.id, email: 'admin@tapora.test', aal: 'aal2' });
  await db.user.createMany({ data: [{ id: cashier.id }, { id: manager.id }, { id: admin.id, isAdmin: true }] });
  const merchant = await db.merchant.create({ data: { name: 'Telegram synthetic shop' } });
  merchantId = merchant.id;
  const store = await db.store.create({ data: { name: 'Bot test branch', merchantId } });
  terminalId = (await db.terminal.create({ data: { name: 'Telegram test terminal', merchantId, storeId: store.id } })).id;
  await db.staffMembership.createMany({ data: [
    { userId: cashier.id, merchantId, role: 'CASHIER', storeId: store.id },
    { userId: manager.id, merchantId, role: 'OWNER' },
  ] });
});
after(async () => { await fx?.close(); });

function newActor(name: string, passwordAge?: number): Actor {
  const id = randomUUID();
  return { id, token: fx.sessionFor({ id, email: `${name}@tapora.test`, passwordAge }) };
}

const authPath = '/telegram/auth';
const textCode = /\b[0-9]{6}\b/;

async function challenge(options?: { actor?: Actor; link?: boolean; origin?: string; redirectUri?: string; expected?: number }) {
  const verifier = randomSecret();
  const state = randomUUID();
  const resp = await fx.api(`${authPath}/challenges`, {
    token: options?.actor?.token, origin: options?.origin,
    body: {
      state, pkce: fx.pkce(verifier), responseType: 'code', method: 'S256', clientId: 'tapora-telegram',
      redirectUri: options?.redirectUri ?? fx.config.telegram!.redirectUri, link: options?.link ?? false,
    },
  });
  assert.equal(resp.status, options?.expected ?? 201, 'Challenge status');
  const payload = resp.ok ? await resp.json() as { browserToken: string; botUrl: string } : null;
  return payload && { ...payload, verifier, state, start: new URL(payload.botUrl).searchParams.get('start') };
}

async function deliverStart(start: string | null, chatId: string) {
  assert.ok(start);
  assert.equal((await fx.webhook(chatId, '/start ' + start)).status, 204);
  return otpFor(chatId);
}

function otpFor(chatId: string) {
  const otp = fx.messages.filter((entry) => entry.chatId === chatId).at(-1)?.text.match(textCode)?.[0];
  assert.ok(otp, 'An OTP was delivered to the private synthetic chat.');
  return otp;
}

async function verify(browserToken: string, otp: string, expected = 200) {
  const response = await fx.api(authPath + '/verify', { body: { browserToken, otp } });
  assert.equal(response.status, expected, 'OTP verification status');
  if (!response.ok) return null;
  const redirect = new URL((await response.json() as { redirectUrl: string }).redirectUrl);
  assert.equal(redirect.origin + redirect.pathname, fx.config.telegram!.redirectUri);
  return redirect;
}

function exchange(code: string, verifier: string, clientSecret = fx.config.telegram!.clientSecret) {
  return fetch(fx.origin + '/api/v1/telegram/auth/token', {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`tapora-telegram:${clientSecret}`).toString('base64')}` },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: fx.config.telegram!.redirectUri,
    }),
  });
}

async function providerSubject(response: Response) {
  assert.equal(response.status, 200);
  const payload = await response.json() as { access_token: string; expires_in: number };
  assert.equal(payload.expires_in, 60);
  const info = await fx.api(authPath + '/userinfo', { token: payload.access_token });
  assert.equal(info.status, 200);
  const json = await info.json() as { sub: string };
  assert.deepEqual(Object.keys(json), ['sub'], 'Provider never attests to an email.');
  return json.sub;
}

async function approvedSubject(chatId: string, linkActor?: Actor) {
  const start = await challenge({ actor: linkActor, link: Boolean(linkActor) });
  assert.ok(start);
  const otp = await deliverStart(start.start, chatId);
  const approved = await verify(start.browserToken, otp);
  assert.ok(approved);
  const code = approved.searchParams.get('code');
  assert.ok(code);
  return providerSubject(await exchange(code, start.verifier));
}

async function customer(chatId = syntheticChat()) {
  const subject = await approvedSubject(chatId);
  const id = randomUUID();
  const token = fx.sessionFor({ id, subjects: [subject], amr: 'oauth' });
  const response = await fx.api('/me', { token });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id, isAdmin: false, memberships: [] });
  return { id, token, chatId, subject };
}

async function saleFor(owner: Actor, channel: ClaimChannel) {
  const key = randomUUID();
  const response = await fx.api('/receipts/ingest', { token: cashier.token, key, body: simulatedSale(terminalId, key) });
  assert.equal(response.status, 201);
  const { receiptId } = await response.json() as { receiptId: string };
  const issued = await fx.api(`/staff/receipts/${receiptId}/handoff`, { token: cashier.token, body: { channel } });
  assert.equal(issued.status, 201);
  const { url } = await issued.json() as { url: string };
  const token = new URLSearchParams(new URL(url).hash.slice(1)).get('t');
  assert.ok(token);
  const claimed = await fx.api('/claims', { token: owner.token, body: { channel, token } });
  assert.equal(claimed.status, 200);
  assert.deepEqual(await claimed.json(), { receiptId });
  assert.equal((await fx.api('/claims', { token: owner.token, body: { channel, token } })).status, 410);
  return receiptId;
}

test('Telegram authentication requires trusted private updates, a hashed OTP and a one-use PKCE code', async () => {
  assert.equal((await fetch(fx.origin + '/healthz')).status, 200);
  const publicConfig = await (await fx.api('/config')).json() as Record<string, unknown>;
  assert.deepEqual(Object.keys(publicConfig).sort(), ['supabasePublishableKey', 'supabaseUrl', 'telegram']);
  await challenge({ origin: 'https://untrusted.example', expected: 403 });
  await challenge({ redirectUri: 'https://untrusted.example/redirect', expected: 400 });
  const item = await challenge();
  assert.ok(item?.start);
  const chat = syntheticChat();
  const input = '/start ' + item.start;
  const count = fx.messages.length;
  assert.equal((await fx.webhook(chat, input, { wrongSecret: true })).status, 401);
  assert.equal((await fx.webhook(chat, input, { group: true })).status, 204);
  assert.equal(fx.messages.length, count);
  const duplicateId = randomInt(1_000_000_000, 2_000_000_000);
  const duplicate = await Promise.all([fx.webhook(chat, input, { duplicateId }), fx.webhook(chat, input, { duplicateId })]);
  assert.deepEqual(duplicate.map((item) => item.status), [204, 204]);
  assert.equal(fx.messages.length, count + 1);
  const otp = otpFor(chat);
  const stored = await fx.ownerDb.telegramAuthChallenge.findUniqueOrThrow({ where: { state: item.state } });
  assert.ok(stored.otpHash && stored.otpHash.length === 64 && stored.otpHash !== otp);
  assert.ok(stored.otpExpiresAt && stored.otpExpiresAt.getTime() - Date.now() <= 5 * 60_000);
  assert.equal((await fx.api(authPath + '/resend', { body: { browserToken: item.browserToken } })).status, 429);
  assert.equal((await fx.webhook(syntheticChat(), input)).status, 204);
  await verify(randomSecret(), otp, 401);
  const approved = await verify(item.browserToken, otp);
  assert.ok(approved);
  assert.equal(approved.searchParams.get('state'), item.state);
  await verify(item.browserToken, otp, 401);
  const code = approved.searchParams.get('code');
  assert.ok(code);
  assert.equal((await exchange(code, item.verifier, randomSecret())).status, 401);
  assert.equal((await exchange(code, randomSecret())).status, 400);
  const attempts = await Promise.all([exchange(code, item.verifier), exchange(code, item.verifier)]);
  assert.deepEqual(attempts.map((value) => value.status).sort(), [200, 400]);
  await providerSubject(attempts.find((value) => value.ok)!);
});

test('OTP expiry and cumulative attempt counters hold across resends', async () => {
  const item = await challenge();
  assert.ok(item);
  const chat = syntheticChat();
  const otp = await deliverStart(item.start, chat);
  const db = fx.ownerDb;
  const challengeRow = await db.telegramAuthChallenge.update({
    where: { state: item.state }, data: { otpExpiresAt: new Date(Date.now() - 5_000) },
  });
  await verify(item.browserToken, otp, 401);
  await db.telegramCustomer.update({
    where: { id: challengeRow.customerId! }, data: { lastOtpAt: new Date(Date.now() - 61_000) },
  });
  assert.equal((await fx.api(authPath + '/resend', { body: { browserToken: item.browserToken } })).status, 204);
  const current = otpFor(chat);
  const wrong = current === '000000' ? '000001' : '000000';
  for (let attempt = 0; attempt < 5; attempt++) await verify(item.browserToken, wrong, 401);
  await verify(item.browserToken, current, 401);
  assert.equal((await db.telegramAuthChallenge.findUniqueOrThrow({ where: { state: item.state } })).attempts, 5);
});

test('verified existing customers link and recover without Telegram acquiring privileged access', async () => {
  await challenge({ actor: newActor('stale', 11 * 60_000), link: true, expected: 403 });
  await challenge({ actor: admin, link: true, expected: 403 });
  const legacy = newActor('legacy');
  const chat = syntheticChat();
  const subject = await approvedSubject(chat, legacy);
  const impostor = fx.sessionFor({ id: randomUUID(), subjects: [subject], amr: 'oauth' });
  assert.equal((await fx.api('/me', { token: impostor })).status, 403);
  const telegram = fx.sessionFor({ id: legacy.id, email: 'legacy@tapora.test', subjects: [subject], amr: 'oauth' });
  const me = await fx.api('/me', { token: telegram });
  assert.equal(me.status, 200);
  assert.equal((await me.json() as { id: string }).id, legacy.id);
  await fx.ownerDb.telegramCustomer.update({ where: { id: subject }, data: { lastOtpAt: new Date(Date.now() - 61_000) } });
  assert.equal(await approvedSubject(chat), subject);
  await fx.drain();
  assert.equal((await fx.api('/admin/audit', { token: telegram })).status, 403);
  assert.equal((await fx.api('/customer/telegram', { method: 'DELETE', token: telegram })).status, 403);
  assert.equal((await fx.api('/customer/telegram', { method: 'DELETE', token: legacy.token })).status, 204);
  assert.equal((await fx.api('/me', { token: telegram })).status, 403);
  assert.equal((await fx.api('/me', { token: legacy.token })).status, 200);
  const archived = await fx.ownerDb.telegramCustomer.findUniqueOrThrow({ where: { id: subject } });
  assert.ok(archived.revokedAt && archived.revokedUserId === legacy.id && !archived.telegramId);
});

test('QR and NFC claims populate one wallet and the bot history, detail, protected PDF and expiring links', async () => {
  const buyer = await customer();
  const other = await customer();
  await fx.drain(); // Initial sign-in alerts are separate from claim events.
  const qr = await saleFor(buyer, 'QR');
  const nfc = await saleFor(buyer, 'NFC');
  const response = await fx.api('/customer/receipts?q=Bot+test+branch', { token: buyer.token });
  assert.equal(response.status, 200);
  const receiptIds = (await response.json() as { items: Array<{ id: string }> }).items.map((row) => row.id);
  assert.deepEqual(new Set(receiptIds), new Set([qr, nfc]));

  const notices = await fx.ownerDb.telegramNotice.findMany({ where: { userId: buyer.id, kind: 'RECEIPT' } });
  assert.equal(notices.length, 2);
  const dispatch = await Promise.all(Array.from({ length: 4 }, () => dispatchNotice(fx.app.db, fx.bot, fx.app.telegram!.links)));
  assert.equal(dispatch.filter((entry) => entry === 'SENT').length, 2);
  const sent = fx.messages.filter((item) => item.chatId === buyer.chatId && item.text === botCopy.uz.receiptEvent);
  assert.equal(sent.length, 2);

  assert.equal((await fx.webhook(buyer.chatId, '/receipts')).status, 204);
  assert.equal(fx.messages.at(-1)?.keyboard?.length, 2);
  assert.equal((await fx.webhook(buyer.chatId, '/search Green tea')).status, 204);
  assert.equal(fx.messages.at(-1)?.keyboard?.length, 2);
  assert.equal((await fx.webhook(buyer.chatId, `r:${qr}`, { callback: true })).status, 204);
  assert.match(fx.messages.at(-1)?.text ?? '', /Non bread × 2/);
  assert.ok(fx.messages.at(-1)?.text.includes('Bot test branch'));
  assert.equal((await fx.webhook(buyer.chatId, `p:${qr}`, { callback: true })).status, 204);
  const pdf = fx.documents.at(-1);
  assert.ok(pdf);
  assert.equal(pdf.chatId, buyer.chatId);
  assert.equal(pdf.pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await fx.webhook(other.chatId, `p:${qr}`, { callback: true })).status, 204);
  assert.equal(fx.documents.at(-1), pdf);
  assert.equal((await fx.api(`/customer/receipts/${qr}/pdf`)).status, 401);
  assert.equal((await fx.api(`/customer/receipts/${qr}/pdf`, { token: other.token })).status, 404);

  const link = sent[0]?.keyboard?.[0]?.[0];
  assert.ok(link && 'url' in link);
  const token = new URLSearchParams(new URL(link.url).hash.slice(1)).get('t');
  assert.ok(token);
  assert.equal((await fx.api('/customer/telegram/receipt-links', { body: { token } })).status, 401);
  assert.equal((await fx.api('/customer/telegram/receipt-links', { token: other.token, body: { token } })).status, 404);
  assert.equal((await fx.api('/customer/telegram/receipt-links', { token: buyer.token, body: { token } })).status, 200);
  const expiredUrl = fx.app.telegram!.links.create({ receiptId: qr, ownerId: buyer.id, customerId: buyer.subject }, Date.now() - 16 * 60_000);
  const expiredToken = new URLSearchParams(new URL(expiredUrl).hash.slice(1)).get('t');
  assert.equal((await fx.api('/customer/telegram/receipt-links', { token: buyer.token, body: { token: expiredToken } })).status, 404);
});

test('refund notices retry known rejection and ambiguous delivery cannot roll back a wallet claim', async () => {
  // A legacy fixture already linked through GoTrue is sufficient for these delivery-state tests.
  const buyer = newActor('delivery');
  await fx.ownerDb.user.create({ data: { id: buyer.id } });
  const chatId = syntheticChat();
  const identity = await fx.ownerDb.telegramCustomer.create({ data: { telegramId: chatId, userId: buyer.id, connectedAt: new Date() } });
  const id = await saleFor(buyer, 'QR');
  fx.outcomes.push({ state: 'UNKNOWN', failure: 'UNCONFIRMED' });
  assert.equal(await dispatchNotice(fx.app.db, fx.bot, fx.app.telegram!.links), 'UNKNOWN');
  assert.equal((await fx.api(`/customer/receipts/${id}`, { token: buyer.token })).status, 200);
  assert.equal(await dispatchNotice(fx.app.db, fx.bot, fx.app.telegram!.links), null);

  const key = randomUUID();
  const refundPath = `/business/${merchantId}/refunds`;
  const body = { receiptId: id, occurredAt: new Date().toISOString(), amountTiyin: 100_000, externalRef: key, reason: 'RETURN' };
  const create = await fx.api(refundPath, { token: manager.token, body, key });
  assert.equal(create.status, 201);
  const retry = await fx.api(refundPath, { token: manager.token, body, key });
  assert.equal(retry.status, 200);
  const rows = await fx.ownerDb.telegramNotice.findMany({ where: { userId: buyer.id, kind: 'REFUND' } });
  assert.equal(rows.length, 1);
  fx.outcomes.push({ state: 'RETRY', afterSeconds: 60 });
  assert.equal(await dispatchNotice(fx.app.db, fx.bot, fx.app.telegram!.links), 'PENDING');
  assert.equal(await dispatchNotice(fx.app.db, fx.bot, fx.app.telegram!.links), null);
  await fx.ownerDb.telegramNotice.update({ where: { id: rows[0]!.id }, data: { nextAttemptAt: new Date(0) } });
  assert.equal(await dispatchNotice(fx.app.db, fx.bot, fx.app.telegram!.links), 'SENT');
  assert.equal((await fx.ownerDb.telegramNotice.findUniqueOrThrow({ where: { id: rows[0]!.id } })).attempts, 2);
  const wallet = await fx.api(`/customer/receipts/${id}`, { token: buyer.token });
  assert.equal((await wallet.json() as { refundTiyin: number }).refundTiyin, 100_000);
  await fx.webhook(chatId, `r:${id}`, { callback: true });
  assert.ok(fx.messages.at(-1)?.text.includes(botCopy.uz.refund));

  await fx.ownerDb.warranty.create({
    data: { ownerId: buyer.id, receiptId: id, position: 0, expiresOn: new Date(`${tashkentDay()}T00:00:00Z`) },
  });
  await fx.ownerDb.cashbackSettlement.create({
    data: { ownerId: buyer.id, receiptId: id, paymentRef: randomUUID(), amountTiyin: 2_000, settledAt: new Date() },
  });
  await Promise.all([queueScheduledNotices(fx.app.db), queueScheduledNotices(fx.app.db)]);
  assert.equal(await fx.ownerDb.telegramNotice.count({ where: { customerId: identity.id, kind: { in: ['CASHBACK', 'WARRANTY'] } } }), 2);
  await fx.drain();
  await fx.webhook(chatId, '/warranties');
  assert.ok(fx.messages.at(-1)?.text.includes('Non bread'));
  await fx.webhook(chatId, '/spending');
  assert.ok(fx.messages.at(-1)?.text.includes(botCopy.uz.spendingIntro));

  await fx.ownerDb.telegramNotice.update({ where: { id: rows[0]!.id }, data: { state: 'SENDING', attemptedAt: new Date(0) } });
  await reconcileNotices(fx.app.db);
  assert.equal((await fx.ownerDb.telegramNotice.findUniqueOrThrow({ where: { id: rows[0]!.id } })).state, 'UNKNOWN');
});

test('Super Admin previews and broadcasts to opted-in customers, with delivery status, retry and audit', async () => {
  const buyer = newActor('opt-in');
  const chatId = syntheticChat();
  await fx.ownerDb.user.create({ data: { id: buyer.id } });
  await fx.ownerDb.telegramCustomer.create({ data: { telegramId: chatId, userId: buyer.id, connectedAt: new Date() } });
  const prefs: TelegramPreferences = {
    locale: 'en', receiptNotices: true, refundNotices: true, warrantyNotices: true, cashbackNotices: true,
    updateNotices: true, promotionNotices: true, testNotices: true,
  };
  assert.equal((await fx.api('/customer/telegram/preferences', { method: 'PUT', token: buyer.token, body: prefs })).status, 200);
  const path = '/admin/telegram/campaigns';
  const body = { kind: 'PROMOTION', audience: 'en', targetId: null, textUz: 'Sinov xabari', textRu: null, textEn: 'Synthetic announcement' };
  assert.equal((await fx.api(path + '/preview', { token: manager.token, body })).status, 403);
  const preview = await fx.api(path + '/preview', { token: admin.token, body });
  assert.equal((await preview.json() as { eligible: number }).eligible, 1);
  const key = randomUUID();
  const created = await fx.api(path, { token: admin.token, body, key });
  assert.equal(created.status, 201);
  const { id } = await created.json() as { id: string };
  assert.equal((await fx.api(path, { token: admin.token, body, key })).status, 200);
  fx.outcomes.push({ state: 'FAILED', failure: 'BLOCKED' });
  assert.equal(await dispatchNotice(fx.app.db, fx.bot, fx.app.telegram!.links), 'FAILED');
  const testBody = { ...body, kind: 'TEST', audience: null, targetId: buyer.id };
  assert.equal((await fx.api(path, { token: admin.token, body: testBody, key: randomUUID() })).status, 201);
  assert.equal(await dispatchNotice(fx.app.db, fx.bot, fx.app.telegram!.links), 'SENT');
  assert.equal(fx.messages.at(-1)?.text, 'Synthetic announcement');
  assert.equal((await fx.api(`${path}/${id}/retry`, { token: admin.token, key: randomUUID(), method: 'POST' })).status, 200);
  await fx.webhook(chatId, '/unsubscribe');
  assert.equal(await dispatchNotice(fx.app.db, fx.bot, fx.app.telegram!.links), 'CANCELLED');
  const details = await fx.api(`${path}/${id}`, { token: admin.token });
  const result = await details.json() as { counts: { CANCELLED: number }; audit: Array<{ action: string }> };
  assert.equal(result.counts.CANCELLED, 1);
  assert.deepEqual(new Set(result.audit.map((entry) => entry.action)), new Set(['TELEGRAM_CAMPAIGN_QUEUED', 'TELEGRAM_CAMPAIGN_RETRIED']));

  // Coordinated tests require separate opt-in even from customers who receive transaction notices.
  assert.equal((await fx.api(path, { token: admin.token, body: testBody, key: randomUUID() })).status, 409);
});
