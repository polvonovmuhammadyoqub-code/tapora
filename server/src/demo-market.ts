import { randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import express, { type ErrorRequestHandler, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import QRCode from 'qrcode';
import { z } from 'zod';
import {
  demoApi, demoCatalog, demoLanguages, demoPath, demoPayments, demoTerminal,
  type DemoChannel, type DemoDelivery, type DemoGuest, type DemoOperator, type DemoReceipt,
} from '@tapora/shared';
import { attachment, demoReceiptPdf } from './advanced/documents.js';
import { ApiError, digest, randomClaimToken } from './security.js';

const sessionMs = 4 * 60 * 60_000;
const deliveryMs = 3 * 60_000;
const guestMs = 30 * 60_000;
const saleInput = z.strictObject({
  payment: z.enum(demoPayments),
  items: z.array(z.strictObject({ productId: z.string().max(32), quantity: z.number().int().min(1).max(20) })).min(1).max(24),
});
const codeInput = z.strictObject({ code: z.string().regex(/^[0-9A-F]{12}$/).optional(), terminal: z.literal(demoTerminal).optional() })
  .refine(({ code, terminal }) => Boolean(code || terminal));
const confirmationInput = z.strictObject({ checkCode: z.string().regex(/^\d{8}$/) });
const catalog = new Map<string, typeof demoCatalog[number]>(demoCatalog.map((product) => [product.id, product]));

interface Guest {
  proof: string;
  checkCode: string;
  channel: DemoChannel;
  receiptUntil?: number;
}
interface Delivery {
  id: string;
  code: string;
  issuedAt: number;
  expiresAt: number;
  cancelled: boolean;
  guests: Guest[];
  approved?: Guest;
  completedAt?: number;
}
interface Sale {
  fingerprint: string;
  receipt: DemoReceipt;
  delivery?: Delivery;
}
interface Session {
  expiresAt: number;
  saleCount: number;
  sales: Map<string, Sale>;
  retiredKeys: Set<string>;
}

const reject = (status: number, code: string) => { throw new ApiError(status, code, code); };
const missing = () => reject(404, 'NOT_FOUND');
const gone = () => reject(410, 'HANDOFF_CLOSED');

function cookie(req: Request, key: string) {
  const value = req.headers.cookie?.split(';').map((item) => item.trim()).find((item) => item.startsWith(key + '='))?.slice(key.length + 1);
  return value?.match(/^[\w-]{43}$/) ? value : '';
}

export function createDemoMarket({
  origin, operatorKey, dist = resolve('apps/demo-pos/dist'), trustProxy = false, now = Date.now,
}: {
  origin: string; operatorKey: string; dist?: string; trustProxy?: boolean; now?: () => number;
}) {
  const url = new URL(origin);
  if (url.origin !== origin || (url.protocol !== 'https:' && !(url.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) || !/^[\w-]{32,128}$/.test(operatorKey)) {
    throw new Error('Set a canonical HTTPS demo origin and a randomly generated operator key. HTTP is available only on loopback.');
  }

  const keyDigest = Buffer.from(digest(operatorKey), 'hex');
  const secure = url.protocol === 'https:';
  const terminalUrl = origin + demoPath + '/tap/' + demoTerminal;
  const sessions = new Map<string, Session>();
  const app = express();
  const api = express.Router();
  app.set('trust proxy', trustProxy ? 1 : false);
  app.disable('x-powered-by');
  app.use(helmet({
    referrerPolicy: { policy: 'no-referrer' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], imgSrc: ["'self'", 'data:'],
        styleSrc: ["'self'"], connectSrc: ["'self'"], frameAncestors: ["'none'"],
        upgradeInsecureRequests: secure ? [] : null,
      },
    },
    strictTransportSecurity: secure ? undefined : false,
  }));

  function limited(limit: number) {
    return rateLimit({ windowMs: 60_000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
      handler: (_req, res) => { res.status(429).json({ error: { code: 'RATE_LIMITED' } }); } });
  }
  const changes = limited(90);
  const connectLimit = limited(24);
  const pdfLimit = limited(12);

  api.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.get('origin') !== origin) reject(403, 'BAD_ORIGIN');
    for (const [id, session] of sessions) if (session.expiresAt <= now()) sessions.delete(id);
    next();
  });
  api.use(express.json({ limit: '5kb' }));
  app.use(demoApi, api);

  const operatorCookie = secure ? '__Secure-tapora-demo-operator' : 'tapora-demo-operator';
  function guestCookie(id: string) { return (secure ? '__Secure-' : '') + 'tapora-demo-guest-' + id; }
  function setProof(res: Response, name: string, value: string, path: string, maxAge: number) {
    res.cookie(name, value, { httpOnly: true, sameSite: 'strict', secure, path, maxAge });
  }

  function operator(req: Request) {
    return sessions.get(digest(cookie(req, operatorCookie))) ?? reject(401, 'OPERATOR_REQUIRED');
  }
  function ownSale(req: Request) {
    const session = operator(req);
    const sale = [...session.sales.values()].find(({ receipt }) => receipt.id === req.params.id) ?? missing();
    return { session, sale };
  }
  function deliveries() {
    return [...sessions.values()].flatMap(({ sales }) => [...sales.values()].flatMap(({ receipt, delivery }) =>
      delivery ? [{ receipt, delivery }] : []));
  }
  function status(delivery: Delivery): DemoDelivery['state'] {
    if (delivery.cancelled) return 'CANCELLED';
    if (delivery.completedAt !== undefined) return 'COMPLETED';
    if (delivery.expiresAt <= now()) return 'EXPIRED';
    if (delivery.approved) return 'CONFIRMED';
    return delivery.guests.length > 0 ? 'CONNECTED' : 'WAITING';
  }
  function deliveryView(d: Delivery): DemoDelivery {
    return {
      id: d.id, state: status(d), expiresAt: new Date(d.expiresAt).toISOString(), code: d.code,
      nfcUrl: terminalUrl, qrUrl: origin + demoPath + '/receive#code=' + d.code,
    };
  }
  function summary(session: Session): DemoOperator {
    const sales = [...session.sales.values()];
    const delivered = sales.flatMap(({ delivery }) => delivery?.completedAt !== undefined ? [delivery] : []);
    const nfcClaims = delivered.filter((value) => value.approved?.channel === 'nfc').length;
    const latest = sales.at(-1);
    return {
      nfcUrl: terminalUrl,
      latest: latest ? { receipt: latest.receipt, delivery: latest.delivery ? deliveryView(latest.delivery) : null } : null,
      dashboard: {
        transactions: sales.length, receipts: sales.length, nfcClaims, qrClaims: delivered.length - nfcClaims,
        delivered: delivered.length, simulatedPaperAvoided: delivered.length,
        averageSeconds: delivered.length
          ? Math.round(delivered.reduce((sum, value) => sum + ((value.completedAt ?? 0) - value.issuedAt), 0) / delivered.length / 100) / 10
          : null,
      },
    };
  }

  api.post('/session', limited(8), (req, res) => {
    const key = z.strictObject({ key: z.string().max(128) }).parse(req.body).key;
    if (!timingSafeEqual(Buffer.from(digest(key), 'hex'), keyDigest)) reject(401, 'INVALID_KEY');
    const existing = sessions.get(digest(cookie(req, operatorCookie)));
    if (existing) { res.json(summary(existing)); return; }
    if (sessions.size >= 16) reject(429, 'SESSION_LIMIT');
    const token = randomClaimToken();
    const session: Session = { expiresAt: now() + sessionMs, saleCount: 0, sales: new Map(), retiredKeys: new Set() };
    sessions.set(digest(token), session);
    setProof(res, operatorCookie, token, demoApi, sessionMs);
    res.status(201).json(summary(session));
  });
  api.get('/session', limited(180), (req, res) => res.json(summary(operator(req))));
  api.delete('/session/sales', changes, (req, res) => {
    const session = operator(req);
    for (const key of session.sales.keys()) session.retiredKeys.add(key);
    session.sales.clear();
    res.json(summary(session));
  });

  api.post('/sales', changes, (req, res) => {
    const session = operator(req);
    const key = z.uuid().parse(req.get('idempotency-key'));
    if (session.retiredKeys.has(key)) reject(409, 'RESET_SALE');
    const input = saleInput.parse(req.body);
    if (new Set(input.items.map(({ productId }) => productId)).size !== input.items.length) reject(422, 'INVALID_INPUT');
    input.items.sort((a, b) => a.productId.localeCompare(b.productId));
    const fingerprint = digest(JSON.stringify(input));
    const previous = session.sales.get(key);
    if (previous) {
      if (previous.fingerprint !== fingerprint) reject(409, 'IDEMPOTENCY_CONFLICT');
      res.json(previous.receipt);
      return;
    }
    if (session.saleCount >= 120) reject(429, 'SALE_LIMIT');
    const items = input.items.map(({ productId, quantity }) => {
      const product = catalog.get(productId) ?? reject(422, 'INVALID_INPUT');
      return { productId, name: product.name, quantity, unitPriceTiyin: product.priceTiyin, lineTotalTiyin: product.priceTiyin * quantity };
    });
    const receipt: DemoReceipt = {
      id: randomUUID(), terminal: demoTerminal, merchant: 'Tapora Market', currency: 'UZS',
      status: 'SIMULATED_PAID', isFiscal: false, payment: input.payment, occurredAt: new Date(now()).toISOString(),
      totalTiyin: items.reduce((sum, item) => sum + item.lineTotalTiyin, 0), items,
    };
    session.sales.set(key, { fingerprint, receipt });
    session.saleCount++;
    res.status(201).json(receipt);
  });

  api.post('/sales/:id/handoff', changes, (req, res) => {
    const { sale } = ownSale(req);
    const previous = sale.delivery && status(sale.delivery);
    if (previous === 'COMPLETED') reject(409, 'ALREADY_CLAIMED');
    if (!previous || previous === 'EXPIRED' || previous === 'CANCELLED') {
      let code: string;
      do { code = randomBytes(6).toString('hex').toUpperCase(); }
      while (deliveries().some((value) => value.delivery.code === code));
      const issuedAt = now();
      sale.delivery = { id: randomUUID(), code, issuedAt, expiresAt: issuedAt + deliveryMs, cancelled: false, guests: [] };
    }
    res.json(deliveryView(sale.delivery ?? missing()));
  });
  api.post('/sales/:id/confirm', changes, (req, res) => {
    const d = ownSale(req).sale.delivery ?? missing();
    const { checkCode } = confirmationInput.parse(req.body);
    if (d.approved?.checkCode === checkCode && ['CONFIRMED', 'COMPLETED'].includes(status(d))) {
      res.json(deliveryView(d)); return;
    }
    if (status(d) !== 'CONNECTED') gone();
    d.approved = d.guests.find((guest) => guest.checkCode === checkCode) ?? missing();
    res.json(deliveryView(d));
  });
  api.post('/sales/:id/cancel', changes, (req, res) => {
    const d = ownSale(req).sale.delivery ?? missing();
    if (status(d) === 'COMPLETED') reject(409, 'ALREADY_CLAIMED');
    d.cancelled = true;
    res.json(deliveryView(d));
  });
  api.get('/sales/:id/qr/:pairingId', limited(60), async (req, res) => {
    const d = ownSale(req).sale.delivery ?? missing();
    if (d.id !== req.params.pairingId || !['WAITING', 'CONNECTED', 'CONFIRMED'].includes(status(d))) gone();
    res.type('png').send(await QRCode.toBuffer(deliveryView(d).qrUrl, { width: 330, margin: 4 }));
  });

  api.post('/connect', connectLimit, (req, res) => {
    const { code, terminal } = codeInput.parse(req.body);
    const available = deliveries();
    const candidates = code ? available.filter((value) => value.delivery.code === code)
      : available.filter((value) => ['WAITING', 'CONNECTED'].includes(status(value.delivery)));
    // A permanent public NFC URI may connect only to an unambiguous pending demo handoff.
    // The receipt is still private until the operator confirms this phone's code.
    if (!code && candidates.length !== 1) reject(409, 'NFC_SELECT_SALE');
    const d = candidates[0]?.delivery ?? missing();
    if (!['WAITING', 'CONNECTED'].includes(status(d)) || d.guests.length >= 12) gone();
    let checkCode: string;
    do { checkCode = String(randomInt(100_000_000)).padStart(8, '0'); }
    while (d.guests.some((guest) => guest.checkCode === checkCode));
    const token = randomClaimToken();
    const guest: Guest = { proof: digest(token), checkCode, channel: terminal ? 'nfc' : 'qr' };
    d.guests.push(guest);
    setProof(res, guestCookie(d.id), token, `${demoApi}/guest/${d.id}`, guestMs + deliveryMs);
    res.status(201).json(guestView(d, guest));
  });

  function ownGuest(req: Request) {
    const id = z.uuid().parse(req.params.id);
    const { receipt, delivery } = deliveries().find((value) => value.delivery.id === id) ?? missing();
    const proof = digest(cookie(req, guestCookie(id)));
    const guest = delivery.guests.find((candidate) => candidate.proof === proof) ?? missing();
    return { receipt, delivery, guest };
  }
  function guestView(d: Delivery, guest: Guest, receipt?: DemoReceipt): DemoGuest {
    let state = status(d);
    if (d.approved && d.approved !== guest) state = 'CANCELLED';
    if (guest.receiptUntil !== undefined && guest.receiptUntil <= now()) state = 'EXPIRED';
    return { id: d.id, state, checkCode: guest.checkCode, expiresAt: new Date(d.expiresAt).toISOString(),
      ...(state === 'COMPLETED' && d.approved === guest && receipt ? { receipt } : {}) };
  }
  api.get('/guest/:id', limited(240), (req, res) => {
    const { delivery, guest, receipt } = ownGuest(req);
    res.json(guestView(delivery, guest, receipt));
  });
  api.post('/guest/:id/claim', changes, (req, res) => {
    const { delivery, guest, receipt } = ownGuest(req);
    const current = guestView(delivery, guest, receipt);
    if (current.state === 'COMPLETED') { res.json(current); return; }
    if (current.state !== 'CONFIRMED') reject(current.state === 'CONNECTED' ? 409 : 410, 'HANDOFF_CLOSED');
    // The approval check and receipt consumption execute synchronously in this single-process service.
    delivery.completedAt = now();
    guest.receiptUntil = delivery.completedAt + guestMs;
    res.json(guestView(delivery, guest, receipt));
  });
  api.get('/guest/:id/pdf', pdfLimit, async (req, res) => {
    const { delivery, guest, receipt } = ownGuest(req);
    const language = z.enum(demoLanguages).default('uz').parse(req.query.lang);
    if (!guestView(delivery, guest, receipt).receipt) missing();
    attachment(res, await demoReceiptPdf(receipt, language), `tapora-demo-${receipt.id}.pdf`, 'pdf');
  });

  app.get('/healthz', (_req, res) => res.json({ status: 'ok', mode: 'demo' }));
  app.get('/', (_req, res) => res.redirect(demoPath));
  app.use(demoPath + '/assets', express.static(resolve(dist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  app.get([demoPath, demoPath + '/receive', demoPath + '/receive/:id', demoPath + '/tap/' + demoTerminal],
    (_req, res) => res.set('Cache-Control', 'no-store').sendFile(resolve(dist, 'index.html')));
  app.use((_req, res) => { res.status(404).json({ error: { code: 'NOT_FOUND' } }); });
  const errors: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) { res.status(error.status).json({ error: { code: error.code } }); return; }
    if (error instanceof z.ZodError || error?.status === 400 || error?.status === 413) {
      res.status(error?.status === 413 ? 413 : 422).json({ error: { code: 'INVALID_INPUT' } }); return;
    }
    if (error?.status === 404) { res.status(404).json({ error: { code: 'NOT_FOUND' } }); return; }
    res.status(500).json({ error: { code: 'SERVICE_ERROR' } });
  };
  app.use(errors);
  return app;
}
