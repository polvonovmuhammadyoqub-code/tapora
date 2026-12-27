import { checkReadiness } from './health.js';
import { log, logRequests } from './logging.js';
import { businessRoutes } from './advanced/business.js';
import { customerReceiptRoutes } from './advanced/customer-receipts.js';
import { customerToolsRoutes } from './advanced/customer-tools.js';
import { customerInsightsRoutes } from './advanced/customer-insights.js';
import { priceRoutes, verificationRoutes } from './advanced/prices.js';
import { Prisma } from './generated/prisma/client.js';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createDatabase } from './db.js';
import {
  claimChannel, claimToken, identifier, receiptInput, uuid,
} from '@tapora/shared/validation';
import { claimTokenPattern, pairingCodePattern, receiptUpdatedEvent, telegramProvider } from '@tapora/shared';
import express, { type Request, type RequestHandler, type ErrorRequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { Server } from 'socket.io';
import { z } from 'zod';
import type { Config } from './config.js';
import { createReceiptService } from './receipts.js';
import { createHandoffs, guestAccessMs } from './handoffs.js';
import { applicantRoutes, cashierInvitationRoutes } from './onboarding.js';
import { pilotAdminRoutes, requirePilotAdmin } from './pilot-admin.js';
import { attachment, receiptPdf } from './advanced/documents.js';
import { type Actor, type Human, ApiError, createAuth, digest, managers, requireRole } from './security.js';
import { createTelegramAuth } from './telegram/auth.js';
import { telegramWebhook } from './telegram/bot.js';
import { createReceiptLinks } from './telegram/links.js';
import { queueCustomerNotice } from './telegram/notices.js';
import { telegramAccountRoutes, telegramAdminRoutes } from './telegram/routes.js';
import { createTelegramBot, type TelegramBot } from './telegram/transport.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const customerRoom = (id: string) => `customer:${id}`;

export function createApp(config: Config, db = createDatabase(config.DATABASE_URL), botOverride?: TelegramBot) {
  const app = express();
  const server = createServer({ requestTimeout: 20_000, headersTimeout: 10_000 }, app);
  const auth = createAuth(config, db);
  const telegram = config.telegram ? {
    bot: botOverride ?? createTelegramBot(config.telegram.token),
    links: createReceiptLinks(config.APP_ORIGIN, config.telegram.otpSecret),
    config: config.telegram,
  } : null;
  const devOrigins = config.NODE_ENV === 'development' ?
    Array.from({ length: 5 }, (_, index) => `http://localhost:${5173 + index}`) : [];
  const supabaseOrigin = new URL(config.SUPABASE_URL).origin;

  const io = new Server(server, {
    transports: ['websocket'],
    serveClient: false,
    connectTimeout: 10_000,
    maxHttpBufferSize: 4_096,
    allowRequest: (req, done) => {
      const origin = req.headers.origin;
      done(null, !origin || origin === config.APP_ORIGIN || devOrigins.includes(origin));
    },
  });
  io.use(async (socket, next) => {
    try {
      const token: unknown = socket.handshake.auth.accessToken;
      if (typeof token !== 'string') return next(new Error('Authentication required.'));
      const actor = await auth.verifyHuman(token);
      // The token payload is used only after Supabase verifies the token.
      const payload = token.split('.')[1] ?? '';
      const expiry = JSON.parse(Buffer.from(payload, 'base64url').toString()).exp;
      if (typeof expiry !== 'number' || expiry * 1_000 <= Date.now()) {
        return next(new Error('Authentication required.'));
      }
      socket.data.userId = actor.id;
      socket.data.expiresIn = Math.min(5 * 60_000, expiry * 1_000 - Date.now());
      next();
    } catch {
      next(new Error('Authentication required.'));
    }
  });
  io.on('connection', (socket) => {
    void socket.join(customerRoom(socket.data.userId));
    const timeout = setTimeout(() => socket.disconnect(true), socket.data.expiresIn);
    socket.on('disconnect', () => clearTimeout(timeout));
  });

  const receipts = createReceiptService(db, config.APP_ORIGIN, (userId) => {
    io.to(customerRoom(userId)).emit(receiptUpdatedEvent);
  }, telegram ? (tx, userId, receiptId) => queueCustomerNotice(tx, userId, 'RECEIPT', receiptId) : undefined);
  const handoffs = createHandoffs(db, config.APP_ORIGIN, receipts, Boolean(telegram));

  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.use(helmet({
    referrerPolicy: { policy: 'no-referrer' },
    strictTransportSecurity: config.NODE_ENV === 'production' ? undefined : false,
    contentSecurityPolicy: {
      directives: {
        connectSrc: ["'self'", supabaseOrigin, config.APP_ORIGIN.replace(/^http/, 'ws')],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.NODE_ENV === 'production' ? [] : null,
      },
    },
  }));

  app.use((_req, res, next) => {
    res.set('X-Request-ID', randomUUID());
    next();
  });
  if (config.NODE_ENV === 'production') app.use(logRequests());
  app.get('/livez', (_req, res) => res.set('Cache-Control', 'no-store').json({ status: 'ok' }));
  let lastReadinessFailure: Awaited<ReturnType<typeof checkReadiness>> = null;
  app.get('/healthz', async (_req, res) => {
    const failure = await checkReadiness(db, Boolean(telegram));
    if (config.NODE_ENV === 'production' && failure !== lastReadinessFailure) {
      if (failure) log('warn', 'readiness_failed', { reason: failure });
      else log('info', 'readiness_recovered');
    }
    lastReadinessFailure = failure;
    const ready = failure === null;
    res.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable' });
  });

  const api = express.Router();
  app.use('/api/v1', api);
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function limiter(limit: number, windowMs: number, perActor = false, skip?: (req: Request) => boolean) {
    return rateLimit({
      limit, windowMs, standardHeaders: 'draft-8', legacyHeaders: false, skip,
      ...(perActor && { keyGenerator: (_req: Request, res: express.Response) => {
        const actor = res.locals.actor as Actor;
        return `${actor.type}:${actor.id}`;
      } }),
      handler: (_req, _res, next) => next(new ApiError(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.')),
    });
  }

  const authenticate = (allowTerminal = false, staffAccess = false): RequestHandler => async (req, res, next) => {
    const actor = await auth.authenticate(req.get('Authorization'), allowTerminal);
    if (staffAccess && actor.type === 'USER' && actor.telegramSession) {
      throw new ApiError(403, 'STAFF_SIGN_IN_REQUIRED', 'Use your staff sign-in for this action.');
    }
    res.locals.actor = actor;
    next();
  };

  const telegramAuth = telegram ? createTelegramAuth(db, telegram.config, telegram.bot, config.APP_ORIGIN) : null;
  if (telegram && telegramAuth) {
    api.use('/telegram/webhook', telegramWebhook(db, telegram.config, config.APP_ORIGIN, telegram.bot, telegram.links, telegramAuth));
  }
  const isPairingPoll = (req: Request) => req.method === 'GET' &&
    /^\/(?:staff\/pairings\/[\da-f-]{36}|handoffs\/[\da-f-]{36}\/status)\/?$/i.test(req.path);
  api.use(limiter(180, 60_000, false, isPairingPoll));
  api.use(limiter(1200, 60_000, false, (req) => !isPairingPoll(req)));
  api.use(express.json({ limit: '64kb' }));
  const human = authenticate();
  const staff = authenticate(false, true);
  const claimLimit = limiter(12, 60_000, true);
  const ingestLimit = limiter(90, 60_000, true);
  const issueLimit = limiter(45, 60_000, true);
  const advancedLimit = limiter(60, 60_000, true);
  const exportLimit = limiter(12, 60_000, true);
  const connectLimit = limiter(18, 60_000);
  const guestExportLimit = limiter(12, 60_000);
  const secureCookie = config.APP_ORIGIN.startsWith('https://');
  const cookieName = (id: string) => `${secureCookie ? '__Secure-' : ''}tapora_handoff_${id}`;
  const requireBrowserOrigin: RequestHandler = (req, _res, next) => {
    const origin = req.get('Origin');
    if ((origin && origin !== config.APP_ORIGIN && !devOrigins.includes(origin)) ||
        req.get('Sec-Fetch-Site') === 'cross-site') {
      throw new ApiError(403, 'FORBIDDEN', 'Use Tapora to complete this handoff.');
    }
    next();
  };

  function proof(req: Request, id: string) {
    const prefix = `${cookieName(id)}=`;
    const matches = req.get('Cookie')?.split(';').map((value) => value.trim())
      .filter((value) => value.startsWith(prefix)) ?? [];
    const value = matches[0]?.slice(prefix.length);
    if (matches.length !== 1 || !value || !claimTokenPattern.test(value)) {
      throw new ApiError(404, 'PAIRING_NOT_FOUND', 'That checkout session is unavailable.');
    }
    return value;
  }

  api.use('/onboarding', staff, applicantRoutes(db, claimLimit));
  api.use('/business/:merchantId/cashier-invitations', staff, cashierInvitationRoutes(db, issueLimit, config.APP_ORIGIN));
  api.use('/business/:merchantId', staff, businessRoutes(db, advancedLimit, exportLimit, Boolean(telegram)));
  const customer = express.Router();
  customer.use(customerReceiptRoutes(db, receipts.ownedDetail, advancedLimit, exportLimit));
  customer.use(customerToolsRoutes(db, receipts.ownedDetail, advancedLimit));
  customer.use(customerInsightsRoutes(db, advancedLimit));
  customer.use(priceRoutes(db));
  api.use('/customer', human, customer);
  api.use('/admin', staff, async (_req, res, next) => {
    await requirePilotAdmin(db, res.locals.actor as Human);
    next();
  });
  api.use('/admin/pilot', pilotAdminRoutes(db, advancedLimit));
  api.use('/admin/advanced', verificationRoutes(db, advancedLimit));
  if (telegram && telegramAuth) {
    api.use('/telegram/auth', telegramAuth.router(limiter(12, 60_000), limiter(30, 60_000), async (authorization) =>
      await auth.authenticate(authorization) as Human));
    api.use('/customer/telegram', human, telegramAccountRoutes(db, advancedLimit, telegram.links));
    api.use('/admin/telegram', telegramAdminRoutes(db, advancedLimit));
  }

  api.get('/config', (_req, res) => {
    res.json({
      supabaseUrl: config.SUPABASE_URL, supabasePublishableKey: config.SUPABASE_PUBLISHABLE_KEY,
      ...(telegram && { telegram: { provider: telegramProvider, username: telegram.config.username } }),
    });
  });

  api.get('/me', human, async (_req, res) => {
    const actor = res.locals.actor as Human;
    const user = await db.user.findUnique({
      where: { id: actor.id },
      select: {
        isAdmin: true,
        memberships: { where: { merchant: { suspendedAt: null } },
          select: { merchantId: true, merchant: { select: { name: true } }, role: true } },
      },
    });
    res.json({
      id: actor.id,
      isAdmin: user?.isAdmin ?? false,
      ...(user?.isAdmin && { adminMfa: Boolean(actor.aal2 && actor.verifiedEmail) }),
      memberships: user?.memberships.map(({ merchant, ...membership }) => ({
        ...membership, merchantName: merchant.name,
      })) ?? [],
    });
  });

  api.get('/terminals', authenticate(true, true), async (_req, res) => {
    const actor = res.locals.actor as Actor;
    const staff = actor.type === 'USER' ? await db.staffMembership.findMany({
      where: { userId: actor.id, merchant: { suspendedAt: null } }, select: { merchantId: true, storeId: true },
    }) : [];
    const terminals = await db.terminal.findMany({
      where: {
        active: true,
        store: { active: true, merchant: { suspendedAt: null } },
        ...(actor.type === 'TERMINAL'
          ? { id: actor.id, credentialHash: actor.credentialHash }
          : { OR: staff.map(({ merchantId, storeId }) => ({ merchantId, ...(storeId && { storeId }) })) }),
      },
      select: {
        id: true, name: true, merchantId: true, publicId: true,
        store: { select: { name: true, merchant: { select: { name: true } } } },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 100,
    });
    res.json(terminals.map(({ store, ...terminal }) => ({
      ...terminal, storeName: store.name, merchantName: store.merchant.name,
    })));
  });

  api.post('/receipts/ingest', authenticate(true, true), ingestLimit, async (req, res) => {
    const actor = res.locals.actor as Actor;
    const data = receiptInput.parse(req.body);
    const key = identifier.parse(req.get('Idempotency-Key'));
    const result = await receipts.ingest(actor, data, key);
    res.status(result.created ? 201 : 200).json(result);
  });

  api.get('/staff/terminals/:id/products', staff, async (req, res) => {
    res.json(await receipts.checkoutProducts(res.locals.actor as Human, uuid.parse(req.params.id)));
  });

  api.post('/staff/receipts/:receiptId/handoff', staff, issueLimit, async (req, res) => {
    const { channel } = z.strictObject({ channel: claimChannel }).parse(req.body);
    const id = uuid.parse(req.params.receiptId);
    res.status(201).json(await receipts.issue(res.locals.actor as Human, id, channel));
  });

  api.post('/staff/receipts/:receiptId/pairings', staff, issueLimit, async (req, res) => {
    const id = uuid.parse(req.params.receiptId);
    res.status(201).json(await handoffs.start(res.locals.actor as Human, id));
  });
  api.get('/staff/pairings/:id', staff, async (req, res) => {
    res.json(await handoffs.staffStatus(res.locals.actor as Human, uuid.parse(req.params.id)));
  });
  api.post('/staff/pairings/:id/confirm', staff, issueLimit, async (req, res) => {
    const input = z.strictObject({ checkCode: z.string().regex(/^\d{8}$/) }).parse(req.body);
    res.json(await handoffs.staffSession(res.locals.actor as Human, uuid.parse(req.params.id), input));
  });
  api.post('/staff/pairings/:id/cancel', staff, issueLimit, async (req, res) => {
    res.json(await handoffs.staffSession(res.locals.actor as Human, uuid.parse(req.params.id), 'cancel'));
  });
  api.post('/handoffs/connect', requireBrowserOrigin, connectLimit, async (req, res) => {
    const { code, terminalPublicId } = z.strictObject({
      code: z.string().regex(pairingCodePattern), terminalPublicId: uuid.optional(),
    }).parse(req.body);
    const { proof, ...pairing } = await handoffs.connect(code, terminalPublicId);
    res.cookie(cookieName(pairing.id), proof, {
      secure: secureCookie, httpOnly: true, sameSite: 'strict',
      path: `/api/v1/handoffs/${pairing.id}`, maxAge: guestAccessMs + 3 * 60_000,
    });
    res.status(201).json(pairing);
  });
  api.get('/handoffs/:id/status', requireBrowserOrigin, async (req, res) => {
    const id = uuid.parse(req.params.id);
    res.json(await handoffs.customerStatus(id, proof(req, id)));
  });
  api.post('/handoffs/:id/complete', requireBrowserOrigin, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const browser = proof(req, id);
    const actor = req.get('Authorization') ? await auth.authenticate(req.get('Authorization')) as Human : undefined;
    res.json(await handoffs.complete(id, browser, actor));
  });
  api.get('/handoffs/:id/receipt', requireBrowserOrigin, async (req, res) => {
    const id = uuid.parse(req.params.id);
    res.json(await receipts.guestDetail(id, digest(proof(req, id))));
  });
  api.get('/handoffs/:id/pdf', requireBrowserOrigin, guestExportLimit, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const { lang } = z.strictObject({ lang: z.enum(['uz', 'ru', 'en']).optional() }).parse(req.query);
    const receipt = await receipts.guestDetail(id, digest(proof(req, id)));
    attachment(res, await receiptPdf(receipt, lang), 'tapora-receipt.pdf', 'pdf');
  });

  api.post('/claims', human, claimLimit, async (req, res) => {
    const { token, channel } = z.strictObject({ token: claimToken, channel: claimChannel }).parse(req.body);
    res.json(await receipts.claim(res.locals.actor as Human, token, channel));
  });

  api.get('/receipts', human, async (_req, res) => {
    const { id } = res.locals.actor as Human;
    res.json(await receipts.ownedBy(id));
  });

  api.get('/receipts/:receiptId', human, async (req, res) => {
    const { id } = res.locals.actor as Human;
    res.json(await receipts.ownedDetail(id, uuid.parse(req.params.receiptId)));
  });

  api.get('/merchants/:merchantId/receipts', staff, async (req, res) => {
    const { id } = res.locals.actor as Human;
    const merchantId = uuid.parse(req.params.merchantId);
    await requireRole(db, id, merchantId, managers);
    res.json(await receipts.forMerchant(merchantId, id));
  });

  api.get('/admin/audit', async (_req, res) => {
    const events = await db.auditLog.findMany({
      include: { merchant: { select: { name: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    res.json(events.map(({ merchant, ...event }) => ({ ...event, merchantName: merchant.name })));
  });

  app.use('/api', (_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'Resource not found.')));

  for (const workspace of ['cashier', 'merchant', 'admin', 'agent', 'customer']) {
    const dist = resolve(root, 'apps', workspace, 'dist');
    const isCustomer = workspace === 'customer';
    const base = isCustomer ? '' : `/${workspace}`;
    app.use(`${base}/assets`, express.static(resolve(dist, 'assets'), { immutable: true, maxAge: '1y' }));
    if (isCustomer) {
      app.get(['/favicon.ico', '/apple-touch-icon.png', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest', '/robots.txt'], (req, res, next) => {
        res.sendFile(req.path.slice(1), { root: dist, headers: { 'Cache-Control': 'no-cache' } }, (error) => {
          if (error) next(error);
        });
      });
    }
    const paths = isCustomer ? [
      '/', '/claim', '/pair', '/receipt/:receiptId', '/tap/:terminalPublicId', '/handoff', '/handoff/:id', '/handoff/:id/save', '/account/recovery', '/privacy',
      ...(telegram ? ['/telegram/authorize', '/telegram/callback', '/telegram/receipt'] : []),
    ] : [`${base}/`];
    app.get(paths, (_req, res, next) => {
      res.set('Cache-Control', 'no-store').sendFile(resolve(dist, 'index.html'), (error) => {
        if (error) next(error);
      });
    });
  }
  // A person following a bad link gets a readable page. API clients and missing assets keep the JSON error.
  app.get(/.*/, (req, res, next) => {
    if (req.path.startsWith('/assets/') || !req.get('accept')?.includes('text/html')) return next();
    res.status(404).set('Cache-Control', 'no-store')
      .sendFile(resolve(root, 'apps/customer/dist/index.html'), (error) => { if (error) next(error); });
  });
  app.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'Resource not found.')));

  const errors: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) {
      if (error.status === 401) res.set('WWW-Authenticate', 'Bearer');
      res.status(error.status).json({ error: { code: error.code, message: error.message } });
    } else if (error instanceof z.ZodError) {
      res.status(422).json({ error: {
        code: 'INVALID_INPUT', message: 'Check the request fields.',
        fields: error.issues.map((issue) => issue.path.filter((part) => typeof part !== 'symbol').join('.')),
      } });
    } else if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2003'].includes(error.code)) {
      res.status(409).json({ error: { code: 'CONFLICT', message: 'The operation conflicts with an existing record.' } });
    } else if (error.type === 'entity.parse.failed' || error instanceof URIError) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'The request could not be parsed.' } });
    } else if (error.type === 'entity.too.large') {
      res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Request body is too large.' } });
    } else if (error.status === 404) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resource not found.' } });
    } else {
      log('error', 'request_failure', {
        requestId: String(res.get('X-Request-ID')),
        prismaCode: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined,
      });
      res.status(500).json({ error: { code: 'INTERNAL', message: 'An unexpected error occurred.' } });
    }
  };
  app.use(errors);
  return { server, io, db, telegram };
}
