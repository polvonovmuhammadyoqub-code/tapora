import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { telegramProvider } from '@tapora/shared';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { createDatabase } from '../src/db.js';
import { dispatchNotice } from '../src/telegram/notices.js';
import type { Keyboard, TelegramBot, TelegramResult } from '../src/telegram/transport.js';

const local = new Set(['127.0.0.1', 'localhost', '[::1]']);
export const randomSecret = () => randomBytes(32).toString('base64url');
export const syntheticChat = () => String(randomBytes(6).readUIntBE(0, 6) + 100_000);
const pkce = (secret: string) => createHash('sha256').update(secret).digest('base64url');

type MockUser = { id: string; email?: string; subjects?: string[]; amr?: 'oauth' | 'password'; passwordAge?: number; aal?: 'aal1' | 'aal2' };
type MockMessage = { chatId: string; text: string; keyboard?: Keyboard };
type MockDocument = { chatId: string; filename: string; pdf: Buffer };

export async function telegramFixture(port: number, fallbackToSiteUrl = false) {
  const base = readConfig();
  const dbSource = new URL(base.DATABASE_URL);
  assert.ok(local.has(dbSource.hostname) && local.has(new URL(base.SUPABASE_URL).hostname), 'Use a synthetic local stack.');
  const runtimeSource = new URL(process.env.TAPORA_TEST_RUNTIME_DATABASE_URL ?? base.DATABASE_URL);
  assert.ok(local.has(runtimeSource.hostname) && runtimeSource.port === dbSource.port &&
    runtimeSource.pathname === dbSource.pathname, 'The runtime fixture must share the synthetic PostgreSQL database.');

  const origin = `http://127.0.0.1:${port}`;
  const messages: MockMessage[] = [];
  const documents: MockDocument[] = [];
  const outcomes: TelegramResult[] = [];
  const sessions = new Map<string, { access_token: string; refresh_token: string; user: ReturnType<typeof userOf> }>();
  const providerUsers = new Map<string, string>();
  const flows = new Map<string, { verifier: string; browserChallenge: string; redirect: string }>();
  const codes = new Map<string, { browserChallenge: string; token: string }>();
  const bot: TelegramBot = {
    async message(chatId, message, keyboard) {
      messages.push({ chatId, text: message, keyboard });
      return outcomes.shift() ?? { state: 'SENT', messageId: String(messages.length) };
    },
    async document(chatId, filename, pdf) {
      documents.push({ chatId, filename, pdf });
      return { state: 'SENT', messageId: String(documents.length) };
    },
    async answer() { return { state: 'SENT' }; },
  };

  function userOf(input: MockUser) {
    return {
      id: input.id, aud: 'authenticated', role: 'authenticated', is_anonymous: false,
      email: input.email ?? '', email_confirmed_at: input.email ? new Date().toISOString() : undefined,
      app_metadata: { provider: input.email ? 'email' : telegramProvider },
      user_metadata: {},
      identities: [
        ...(input.email ? [{ provider: 'email', id: input.id, user_id: input.id, identity_id: randomUUID() }] : []),
        ...(input.subjects ?? []).map((id) => ({ provider: telegramProvider, id, user_id: input.id, identity_id: randomUUID() })),
      ],
    };
  }

  function sessionFor(input: MockUser) {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const expires = Math.floor(Date.now() / 1_000) + 3600;
    const method = input.amr ?? 'password';
    const timestamp = Math.floor((Date.now() - (input.passwordAge ?? 0)) / 1_000);
    const token = `${encode({ alg: 'HS256' })}.${encode({
      sub: input.id, exp: expires, aal: input.aal, amr: [{ method, timestamp }], session_id: randomUUID(),
    })}.${randomSecret()}`;
    sessions.set(token, { access_token: token, refresh_token: randomSecret(), user: userOf(input) });
    return token;
  }

  let authOrigin = '';
  let clientSecret = '';
  const mockAuth = createServer(async (req, res) => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const redirect = (url: string) => { res.writeHead(302, { Location: url }); res.end(); };
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'authorization,apikey,content-type,x-client-info,x-supabase-api-version');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    try {
      const url = new URL(req.url ?? '/', authOrigin);
      if (url.pathname === '/auth/v1/user') {
        const token = req.headers.authorization?.slice(7);
        const user = token ? sessions.get(token)?.user : undefined;
        return reply(user ? 200 : 401, user ?? { message: 'Invalid synthetic session' });
      }
      if (url.pathname === '/auth/v1/authorize') {
        const redirectTo = url.searchParams.get('redirect_to');
        const browserChallenge = url.searchParams.get('code_challenge');
        if (redirectTo !== origin + '/telegram/callback' || url.searchParams.get('provider') !== telegramProvider ||
            !browserChallenge || url.searchParams.get('code_challenge_method') !== 's256') {
          return reply(400, { message: 'Invalid synthetic authorization' });
        }
        const state = randomUUID();
        const verifier = randomSecret();
        flows.set(state, { verifier, browserChallenge, redirect: redirectTo });
        const params = new URLSearchParams({
          state, client_id: 'tapora-telegram', redirect_uri: authOrigin + '/auth/v1/callback',
          response_type: 'code', code_challenge_method: 'S256', code_challenge: pkce(verifier),
        });
        return redirect(`${origin}/telegram/authorize?${params}`);
      }
      if (url.pathname === '/auth/v1/callback') {
        const state = url.searchParams.get('state') ?? '';
        const flow = flows.get(state);
        const code = url.searchParams.get('code');
        if (!flow || !code) return reply(400, { message: 'Invalid synthetic callback' });
        flows.delete(state);
        const exchanged = await fetch(origin + '/api/v1/telegram/auth/token', {
          method: 'POST',
          headers: { Authorization: `Basic ${Buffer.from(`tapora-telegram:${clientSecret}`).toString('base64')}` },
          body: new URLSearchParams({
            grant_type: 'authorization_code', code, redirect_uri: authOrigin + '/auth/v1/callback', code_verifier: flow.verifier,
          }),
        });
        if (!exchanged.ok) return reply(502, { message: 'Provider token exchange failed' });
        const providerToken = (await exchanged.json() as { access_token: string }).access_token;
        const info = await fetch(origin + '/api/v1/telegram/auth/userinfo', { headers: { Authorization: `Bearer ${providerToken}` } });
        if (!info.ok) return reply(502, { message: 'Provider subject lookup failed' });
        const { sub } = await info.json() as { sub: string };
        const userId = providerUsers.get(sub) ?? randomUUID();
        providerUsers.set(sub, userId);
        const token = sessionFor({ id: userId, subjects: [sub], amr: 'oauth' });
        const authCode = randomSecret();
        codes.set(authCode, { token, browserChallenge: flow.browserChallenge });
        return redirect(`${fallbackToSiteUrl ? origin + '/' : flow.redirect}?code=${authCode}`);
      }
      if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const data = JSON.parse(Buffer.concat(chunks).toString()) as { auth_code: string; code_verifier: string };
        const exchange = codes.get(data.auth_code);
        if (!exchange || pkce(data.code_verifier) !== exchange.browserChallenge) return reply(400, { message: 'Invalid synthetic PKCE' });
        codes.delete(data.auth_code);
        return reply(200, { ...sessions.get(exchange.token), expires_in: 3600, token_type: 'bearer' });
      }
      return reply(404, { message: 'Synthetic endpoint unavailable' });
    } catch {
      return reply(500, { message: 'Synthetic Auth request failed' });
    }
  });
  mockAuth.listen(0, '127.0.0.1');
  await once(mockAuth, 'listening');
  const address = mockAuth.address();
  assert.ok(address && typeof address !== 'string');
  authOrigin = `http://127.0.0.1:${address.port}`;

  const config = readConfig({
    NODE_ENV: 'test', APP_ORIGIN: origin, SUPABASE_URL: authOrigin,
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_telegram_test', DATABASE_URL: runtimeSource.href,
    TELEGRAM_AUTH_ENABLED: 'true', TELEGRAM_BOT_TOKEN: `1:${randomSecret()}`,
    TELEGRAM_BOT_USERNAME: 'TaporaFixtureBot', TELEGRAM_WEBHOOK_SECRET: randomSecret(),
    TELEGRAM_OTP_SECRET: randomSecret(), TELEGRAM_OAUTH_CLIENT_SECRET: randomSecret(),
  });
  assert.ok(config.telegram);
  clientSecret = config.telegram.clientSecret;
  const app = createApp(config, undefined, bot);
  const ownerDb = createDatabase(base.DATABASE_URL);
  app.server.listen(port, '127.0.0.1');
  await once(app.server, 'listening');

  let updateId = randomBytes(4).readUInt32BE(0);
  function webhook(chatId: string, text: string, options?: { duplicateId?: number; wrongSecret?: boolean; group?: boolean; callback?: boolean }) {
    const from = { id: Number(chatId), is_bot: false };
    const chat = { id: Number(chatId), type: options?.group ? 'group' : 'private' };
    const data = options?.callback ? { callback_query: { from, id: randomUUID(), data: text, message: { chat } } }
      : { message: { from, chat, text, date: Math.floor(Date.now() / 1_000) } };
    return fetch(origin + '/api/v1/telegram/webhook', {
      method: 'POST', headers: {
        'Content-Type': 'application/json',
        'X-Telegram-Bot-Api-Secret-Token': options?.wrongSecret ? 'wrong' : config.telegram!.webhookSecret,
      },
      body: JSON.stringify({ update_id: options?.duplicateId ?? updateId++, ...data }),
    });
  }

  function api(path: string, options: { token?: string; key?: string; body?: unknown; method?: string; origin?: string } = {}) {
    const headers = new Headers({ Origin: options.origin ?? origin });
    if (options.token) headers.set('Authorization', `Bearer ${options.token}`);
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    if (options.key) headers.set('Idempotency-Key', options.key);
    return fetch(`${origin}/api/v1${path}`, {
      headers, method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
    });
  }

  async function drain() {
    for (let n = 0; n < 100; n++) {
      if (!await dispatchNotice(app.db, bot, app.telegram!.links)) break;
    }
  }

  return {
    app, ownerDb, config, origin, api, webhook, bot, messages, documents, outcomes, sessionFor, drain, pkce,
    async close() {
      await app.io.close();
      await Promise.all([app.db.$disconnect(), ownerDb.$disconnect(),
        new Promise<void>((resolve, reject) => mockAuth.close((error) => error ? reject(error) : resolve()))]);
    },
  };
}
