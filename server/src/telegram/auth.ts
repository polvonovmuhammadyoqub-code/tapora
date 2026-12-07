import { createHash, createHmac, randomInt } from 'node:crypto';
import { Router, urlencoded, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Db } from '../advanced/common.js';
import type { TelegramConfig } from '../config.js';
import type { PrismaClient, TelegramAuthChallenge } from '../generated/prisma/client.js';
import { ApiError, digest, randomClaimToken, type Human } from '../security.js';
import { canRecoverWithPassword, equalSecret, isTelegramRestricted, telegramClientId } from './identity.js';
import type { TelegramBot } from './transport.js';
import { botCopy } from './locale.js';
import { queueCustomerNotice } from './notices.js';

const secret = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const code = z.string().regex(/^\d{6}$/);
const stateSchema = z.string().regex(/^[A-Za-z0-9_.-]{16,512}$/);
const challengeInput = z.strictObject({
  state: stateSchema, pkce: secret, clientId: z.literal(telegramClientId),
  responseType: z.literal('code'), redirectUri: z.string().max(300), method: z.literal('S256'),
  link: z.boolean(),
});
const exchangeInput = z.object({
  grant_type: z.literal('authorization_code'), code: secret,
  code_verifier: z.string().regex(/^[A-Za-z0-9_.~-]{43,128}$/), redirect_uri: z.string().max(300),
});
const otpLifetime = 5 * 60_000;
const pairingLifetime = 15 * 60_000;
const maxAttempts = 5;
const authUnavailable = () => new ApiError(410, 'TELEGRAM_CHALLENGE_UNAVAILABLE', 'Start a new Telegram verification.');
const delayUntil = (time: Date, ms: number) => new Date(time.getTime() + ms);

type OtpOutcome = { chat: string; text: string } | null;
type ActorForLink = Pick<Human, 'id' | 'verifiedEmail' | 'passwordAt'>;

function browserOnly(origin: string): RequestHandler {
  return (req, _res, next) => {
    if (req.get('Origin') !== origin) throw new ApiError(403, 'FORBIDDEN', 'Use the Tapora website to continue.');
    next();
  };
}

export function createTelegramAuth(db: PrismaClient, config: TelegramConfig, bot: TelegramBot, origin: string) {
  const hashCode = (id: string, value: string) => createHmac('sha256', config.otpSecret)
    .update(`tapora-telegram-otp:${id}:${value}`).digest('hex');

  const isOpen = (challenge: TelegramAuthChallenge, now: Date) =>
    challenge.expiresAt > now && !challenge.approvedAt && challenge.attempts < maxAttempts;

  async function issueOtp(tx: Db, challenge: TelegramAuthChallenge, customerId: string, now: Date): Promise<OtpOutcome> {
    await tx.$queryRaw`SELECT id FROM "tapora"."TelegramCustomer" WHERE id = ${customerId}::uuid FOR UPDATE`;
    const account = await tx.telegramCustomer.findUnique({ where: { id: customerId } });
    if (!account?.telegramId || account.revokedAt) return null;
    if (account.lastOtpAt && delayUntil(account.lastOtpAt, 60_000) > now) return null;
    const currentWindow = account.otpWindow && delayUntil(account.otpWindow, pairingLifetime) > now;
    if (currentWindow && account.otpCount >= 3) return null;
    const value = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await tx.telegramCustomer.update({
      where: { id: customerId },
      data: { lastOtpAt: now, otpWindow: currentWindow ? account.otpWindow : now, otpCount: currentWindow ? account.otpCount + 1 : 1 },
    });
    await tx.telegramAuthChallenge.update({
      where: { id: challenge.id },
      data: { customerId, otpHash: hashCode(challenge.id, value), otpExpiresAt: delayUntil(now, otpLifetime) },
    });
    return { chat: account.telegramId, text: botCopy[account.locale].otp(value) };
  }

  async function acceptStart(tx: Db, payload: string, chat: string) {
    const start = secret.safeParse(payload);
    if (!start.success) return null;
    const [challenge] = await tx.$queryRaw<TelegramAuthChallenge[]>`
      SELECT * FROM "tapora"."TelegramAuthChallenge" WHERE "startHash" = ${digest(start.data)} FOR UPDATE
    `;
    const now = new Date();
    if (!challenge || !isOpen(challenge, now) || challenge.customerId) return null;
    await tx.telegramCustomer.createMany({ data: [{ telegramId: chat }], skipDuplicates: true });
    const account = await tx.telegramCustomer.findUniqueOrThrow({ where: { telegramId: chat }, select: { id: true } });
    // Permanently bind the start payload on its first use, even when the chat has reached its OTP limit.
    await tx.telegramAuthChallenge.update({ where: { id: challenge.id }, data: { customerId: account.id } });
    return issueOtp(tx, challenge, account.id, now);
  }

  async function createChallenge(input: z.infer<typeof challengeInput>, actor?: ActorForLink) {
    if (input.redirectUri !== config.redirectUri) {
      throw new ApiError(400, 'INVALID_OAUTH_REQUEST', 'Start again from the Tapora sign-in screen.');
    }
    if (input.link && (!actor || !canRecoverWithPassword(actor) || await isTelegramRestricted(db, actor.id))) {
      throw new ApiError(403, 'RECENT_PASSWORD_REQUIRED', 'Sign in again with your verified email and password before linking Telegram.');
    }
    if (input.link && actor && await db.telegramCustomer.findUnique({ where: { userId: actor.id }, select: { id: true } })) {
      throw new ApiError(409, 'TELEGRAM_ALREADY_CONNECTED', 'Disconnect the existing Telegram account first.');
    }
    const start = randomClaimToken();
    const browserToken = randomClaimToken();
    const created = await db.telegramAuthChallenge.createMany({
      data: [{
        state: input.state, pkce: input.pkce, linkUserId: input.link ? actor?.id : undefined,
        browserHash: digest(browserToken), startHash: digest(start), expiresAt: delayUntil(new Date(), pairingLifetime),
      }],
      skipDuplicates: true,
    });
    if (!created.count) throw authUnavailable();
    return { browserToken, botUrl: `https://t.me/${config.username}?start=auth_${start}` };
  }

  async function resend(browserToken: string) {
    const outcome = await db.$transaction(async (tx) => {
      const [challenge] = await tx.$queryRaw<TelegramAuthChallenge[]>`
        SELECT * FROM "tapora"."TelegramAuthChallenge" WHERE "browserHash" = ${digest(browserToken)} FOR UPDATE
      `;
      const now = new Date();
      if (!challenge || !isOpen(challenge, now) || !challenge.customerId) throw authUnavailable();
      return issueOtp(tx, challenge, challenge.customerId, now);
    });
    if (!outcome) throw new ApiError(429, 'OTP_COOLDOWN', 'Wait before requesting another code.');
    const result = await bot.message(outcome.chat, outcome.text);
    if (result.state !== 'SENT') throw new ApiError(503, 'OTP_DELIVERY_UNCONFIRMED', 'Check Telegram before requesting another code.');
  }

  async function approve(browserToken: string, otp: string) {
    const authorizationCode = randomClaimToken();
    const result = await db.$transaction(async (tx) => {
      const [challenge] = await tx.$queryRaw<TelegramAuthChallenge[]>`
        SELECT * FROM "tapora"."TelegramAuthChallenge" WHERE "browserHash" = ${digest(browserToken)} FOR UPDATE
      `;
      const now = new Date();
      if (!challenge || !isOpen(challenge, now) || !challenge.customerId ||
          !challenge.otpExpiresAt || challenge.otpExpiresAt <= now || !challenge.otpHash) return null;
      if (!equalSecret(challenge.otpHash, hashCode(challenge.id, otp))) {
        await tx.telegramAuthChallenge.update({ where: { id: challenge.id }, data: { attempts: { increment: 1 } } });
        return null;
      }

      await tx.$queryRaw`SELECT id FROM "tapora"."TelegramCustomer" WHERE id = ${challenge.customerId}::uuid FOR UPDATE`;
      const account = await tx.telegramCustomer.findUniqueOrThrow({ where: { id: challenge.customerId } });
      const target = challenge.linkUserId;
      if (account.revokedAt || !account.telegramId ||
          (account.userId && await isTelegramRestricted(tx, account.userId)) ||
          (target && (account.userId || await isTelegramRestricted(tx, target))) ||
          (account.linkUserId && account.linkUntil && account.linkUntil > now && account.linkUserId !== target)) {
        return null;
      }
      if (target || account.linkUserId) {
        await tx.telegramCustomer.update({
          where: { id: account.id },
          data: { linkUserId: target, linkUntil: target ? delayUntil(now, pairingLifetime) : null },
        });
      }
      await tx.telegramAuthChallenge.update({
        where: { id: challenge.id },
        data: {
          otpHash: null, otpExpiresAt: null, approvedAt: now,
          codeHash: digest(authorizationCode), codeExpiresAt: delayUntil(now, 90_000),
        },
      });
      if (account.userId) await queueCustomerNotice(tx, account.userId, 'SECURITY', challenge.id);
      return challenge.state;
    });
    if (!result) throw new ApiError(401, 'INVALID_TELEGRAM_CODE', 'The Telegram code is incorrect, expired or already used.');
    const redirect = new URL(config.redirectUri);
    redirect.searchParams.set('code', authorizationCode);
    redirect.searchParams.set('state', result);
    return { redirectUrl: redirect.href };
  }

  function router(startLimit: RequestHandler, checkLimit: RequestHandler, authenticateLink: (authorization?: string) => Promise<Human>) {
    const routes = Router();
    const browser = browserOnly(origin);

    routes.post('/challenges', startLimit, browser, async (req, res) => {
      const input = challengeInput.parse(req.body);
      const actor = input.link ? await authenticateLink(req.get('Authorization')) : undefined;
      res.status(201).json(await createChallenge(input, actor));
    });
    routes.post('/resend', startLimit, browser, async (req, res) => {
      const { browserToken } = z.strictObject({ browserToken: secret }).parse(req.body);
      await resend(browserToken);
      res.sendStatus(204);
    });
    routes.post('/verify', checkLimit, browser, async (req, res) => {
      const { browserToken, otp } = z.strictObject({ browserToken: secret, otp: code }).parse(req.body);
      res.json(await approve(browserToken, otp));
    });

    routes.post('/token', urlencoded({ extended: false, limit: '4kb', parameterLimit: 10 }), async (req, res) => {
      // Supabase's OAuth client can use HTTP Basic or form credentials.
      const auth = req.get('Authorization');
      let id = req.body?.client_id;
      let password = req.body?.client_secret;
      if (auth) {
        const basic = /^Basic ([A-Za-z0-9+/=]{1,400})$/.exec(auth);
        const values = basic?.[1] ? /^([^:]+):([^:]+)$/.exec(Buffer.from(basic[1], 'base64').toString()) : null;
        id = values?.[1];
        password = values?.[2];
      }
      if (id !== telegramClientId || typeof password !== 'string' || !equalSecret(password, config.clientSecret)) {
        res.status(401).json({ error: 'invalid_client' });
        return;
      }
      const input = exchangeInput.safeParse(req.body);
      if (!input.success || input.data.redirect_uri !== config.redirectUri) {
        res.status(400).json({ error: 'invalid_grant' });
        return;
      }
      const { code, code_verifier } = input.data;
      const verifier = createHash('sha256').update(code_verifier).digest('base64url');
      const providerToken = randomClaimToken();
      const now = new Date();
      const changed = await db.telegramAuthChallenge.updateMany({
        where: {
          codeHash: digest(code), codeUsedAt: null, codeExpiresAt: { gt: now }, pkce: verifier,
          customer: { is: { revokedAt: null, telegramId: { not: null } } },
        },
        data: { codeUsedAt: now, providerHash: digest(providerToken), providerExpiresAt: delayUntil(now, 60_000) },
      });
      if (!changed.count) {
        res.status(400).json({ error: 'invalid_grant' });
        return;
      }
      res.json({ access_token: providerToken, token_type: 'Bearer', expires_in: 60 });
    });

    routes.get('/userinfo', async (req, res) => {
      const accessToken = /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '')?.[1];
      const token = secret.safeParse(accessToken);
      const challenge = token.success ? await db.telegramAuthChallenge.findFirst({
        where: { providerHash: digest(token.data), providerExpiresAt: { gt: new Date() } },
        select: { customer: { select: { id: true, revokedAt: true, userId: true } } },
      }) : null;
      const account = challenge?.customer;
      if (!account || account.revokedAt || (account.userId && await isTelegramRestricted(db, account.userId))) {
        res.status(401).json({ error: 'invalid_token' });
        return;
      }
      // GoTrue's email-optional provider receives only a stable opaque subject.
      res.json({ sub: account.id });
    });

    return routes;
  }

  return { acceptStart, router };
}
