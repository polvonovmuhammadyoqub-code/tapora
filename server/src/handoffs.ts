import { randomBytes, randomInt } from 'node:crypto';
import QRCode from 'qrcode';
import type { CustomerPairing, PairingCompletion, PairingState, PairingStatus, StaffPairingStatus, StartedPairing } from '@tapora/shared';
import type { Prisma, PrismaClient } from './generated/prisma/client.js';
import { authorizedTerminal, databaseTime, lockReceipt, type createReceiptService } from './receipts.js';
import { ApiError, digest, randomClaimToken, type Human } from './security.js';

const pairingMs = 3 * 60_000;
export const guestAccessMs = 30 * 60_000;
const connectionLimit = 16;
// Taps need no sale code, so they may not use up the connections kept for customers who have one.
const tapConnectionLimit = 8;
type Session = {
  id: string; expiresAt: Date; completedAt: Date | null; cancelledAt: Date | null;
};

function missing(): never {
  throw new ApiError(404, 'PAIRING_NOT_FOUND', 'That checkout session is unavailable.');
}

function unavailable(): never {
  throw new ApiError(410, 'PAIRING_UNAVAILABLE', 'Ask the cashier to start a new handoff.');
}

function waiting(): never {
  throw new ApiError(409, 'PAIRING_NOT_CONFIRMED', 'Ask the cashier to confirm the code on your phone.');
}

function status(session: Session, now: Date, connection?: { approvedAt: Date | null } | null): PairingStatus {
  let state: PairingState = 'WAITING';
  if (session.cancelledAt) state = 'CANCELLED';
  else if (session.completedAt) state = 'COMPLETED';
  else if (session.expiresAt <= now) state = 'EXPIRED';
  else if (connection?.approvedAt) state = 'CONFIRMED';
  else if (connection) state = 'CONNECTED';
  return { id: session.id, state, expiresAt: session.expiresAt.toISOString() };
}

export function createHandoffs(
  db: PrismaClient, origin: string, receipts: ReturnType<typeof createReceiptService>, telegramEnabled = false,
) {
  async function activeTerminal(tx: Prisma.TransactionClient, id: string, publicId?: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT t.id FROM "tapora"."Terminal" t
      JOIN "tapora"."Store" s ON (s.id, s."merchantId") = (t."storeId", t."merchantId")
      JOIN "tapora"."Merchant" m ON m.id = t."merchantId"
      WHERE t.id = ${id}::uuid AND (${publicId ?? null}::uuid IS NULL OR t."publicId" = ${publicId ?? null}::uuid)
        AND t.active AND s.active AND m."suspendedAt" IS NULL
      FOR SHARE OF t, s, m
    `;
    return rows.length > 0;
  }

  async function staffScope(tx: Prisma.TransactionClient, actor: Human, receiptId: string) {
    const target = await tx.receipt.findUnique({ where: { id: receiptId }, select: { terminalId: true } });
    if (!target) missing();
    const terminal = await authorizedTerminal(tx, actor, target.terminalId);
    const receipt = await lockReceipt(tx, receiptId);
    if (!receipt || receipt.merchantId !== terminal.merchantId) missing();
    return { terminal, receipt };
  }

  async function start(actor: Human, receiptId: string): Promise<StartedPairing> {
    const code = randomBytes(6).toString('hex').toUpperCase();
    const qrUrl = new URL('/handoff', origin);
    qrUrl.hash = new URLSearchParams({ code }).toString();
    const qrImage = await QRCode.toDataURL(qrUrl.href, { width: 288, margin: 3 });
    return db.$transaction(async (tx) => {
      const { terminal, receipt } = await staffScope(tx, actor, receiptId);
      if (receipt.claimedById || await tx.handoffSession.findFirst({
        where: { receiptId, completedAt: { not: null } }, select: { id: true },
      })) throw new ApiError(409, 'ALREADY_CLAIMED', 'This receipt was already handed off.');
      const now = await databaseTime(tx);
      await tx.claimToken.updateMany({
        where: { receiptId, consumedAt: null, revokedAt: null }, data: { revokedAt: now },
      });
      await tx.handoffSession.updateMany({
        where: { receiptId, cancelledAt: null, completedAt: null, expiresAt: { gt: now } },
        data: { cancelledAt: now },
      });
      const session = await tx.handoffSession.create({
        data: { receiptId, codeDigest: digest(code), expiresAt: new Date(now.getTime() + pairingMs) },
      });
      await tx.auditLog.create({ data: {
        merchantId: receipt.merchantId, actorId: actor.id, actorType: 'USER',
        action: 'CLAIM_ISSUED', resourceId: receipt.id,
      } });
      return {
        ...status(session, now), code, qrUrl: qrUrl.href, qrImage,
        nfcUrl: new URL(`/tap/${terminal.publicId}`, origin).href,
      };
    });
  }

  async function staffStatus(actor: Human, id: string): Promise<StaffPairingStatus> {
    const [row] = await db.$queryRaw<Array<Session & {
      now: Date; connected: boolean; approvedAt: Date | null; delivery: StaffPairingStatus['telegramDelivery'] | null;
    }>>`
      SELECT h.id, h."expiresAt", h."cancelledAt", h."completedAt", clock_timestamp() AS now,
        c.id IS NOT NULL AS connected, c."approvedAt", notice.state::text AS delivery
      FROM "tapora"."HandoffSession" h
      JOIN "tapora"."Receipt" r ON r.id = h."receiptId"
      JOIN "tapora"."Terminal" t ON (t.id, t."merchantId") = (r."terminalId", r."merchantId")
      JOIN "tapora"."Store" s ON (s.id, s."merchantId") = (t."storeId", t."merchantId")
      JOIN "tapora"."Merchant" m ON m.id = r."merchantId"
      JOIN "tapora"."StaffMembership" sm ON sm."merchantId" = m.id AND sm."userId" = ${actor.id}::uuid
      JOIN "tapora"."User" u ON u.id = sm."userId"
      LEFT JOIN LATERAL (
        SELECT id, "approvedAt" FROM "tapora"."HandoffConnection" WHERE "sessionId" = h.id
        ORDER BY "approvedAt" DESC NULLS LAST LIMIT 1
      ) c ON true
      LEFT JOIN "tapora"."TelegramNotice" notice ON notice."eventKey" = 'RECEIPT:' || r.id::text
        AND ${telegramEnabled} AND h."completedAt" IS NOT NULL
      WHERE h.id = ${id}::uuid AND t.active AND s.active AND m."suspendedAt" IS NULL AND u."suspendedAt" IS NULL
        AND (sm."storeId" IS NULL OR sm."storeId" = s.id)
    `;
    if (!row) missing();
    const current = status(row, row.now, row.connected ? row : null);
    return telegramEnabled && current.state === 'COMPLETED'
      ? { ...current, telegramDelivery: row.delivery ?? 'NOT_REQUESTED' } : current;
  }

  async function staffSession(actor: Human, id: string, action: { checkCode: string } | 'cancel'): Promise<StaffPairingStatus> {
    return db.$transaction(async (tx) => {
      const prior = await tx.handoffSession.findUnique({ where: { id }, select: { receiptId: true } });
      if (!prior) missing();
      const { receipt } = await staffScope(tx, actor, prior.receiptId);
      const session = await tx.handoffSession.findUniqueOrThrow({ where: { id } });
      const now = await databaseTime(tx);
      const connection = await tx.handoffConnection.findFirst({
        where: { sessionId: id }, orderBy: { approvedAt: { sort: 'desc', nulls: 'last' } },
        select: { id: true, approvedAt: true, checkCode: true },
      });
      const current = status(session, now, connection);
      if (current.state === 'CANCELLED' && action === 'cancel') return current;
      if (current.state === 'CONFIRMED' && typeof action === 'object' && connection?.checkCode === action.checkCode) {
        return current;
      }
      if (current.state !== 'WAITING' && current.state !== 'CONNECTED' &&
          !(current.state === 'CONFIRMED' && action === 'cancel')) unavailable();
      if (receipt.claimedById) unavailable();
      if (action === 'cancel') {
        await tx.handoffSession.update({ where: { id }, data: { cancelledAt: now } });
      } else {
        const selected = await tx.handoffConnection.findUnique({
          where: { sessionId_checkCode: { sessionId: id, checkCode: action.checkCode } }, select: { id: true },
        });
        if (!selected) missing();
        await tx.handoffConnection.update({ where: { id: selected.id }, data: { approvedAt: now } });
      }
      await tx.advancedEvent.create({ data: {
        actorId: actor.id, merchantId: receipt.merchantId, resourceId: id,
        action: action === 'cancel' ? 'HANDOFF_CANCELLED' : 'HANDOFF_CONFIRMED',
      } });
      return { ...current, state: action === 'cancel' ? 'CANCELLED' : 'CONFIRMED' } satisfies PairingStatus;
    });
  }

  // A static tag identifies a till, not a sale. Without a code, connect only when the till has one open sale.
  async function openSale(tx: Prisma.TransactionClient, terminalPublicId: string) {
    const terminal = await tx.terminal.findUnique({ where: { publicId: terminalPublicId }, select: { id: true } });
    if (!terminal || !await activeTerminal(tx, terminal.id)) missing();
    const now = await databaseTime(tx);
    const open = await tx.handoffSession.findMany({
      where: {
        receipt: { terminalId: terminal.id }, cancelledAt: null, completedAt: null, expiresAt: { gt: now },
      },
      select: { id: true, receiptId: true, receipt: { select: { terminalId: true } } }, take: 2,
    });
    if (!open[0]) throw new ApiError(409, 'NO_OPEN_SALE', 'The cashier has not opened a receipt on this till yet.');
    if (open.length > 1) throw new ApiError(409, 'SALE_CODE_REQUIRED', 'Ask the cashier for the code for this sale.');
    return open[0];
  }

  async function connect(input: { code: string; terminalPublicId?: string } | { code?: undefined; terminalPublicId: string }) {
    const { code, terminalPublicId } = input;
    const proof = randomClaimToken();
    const data = await db.$transaction(async (tx) => {
      const target = input.code === undefined ? await openSale(tx, input.terminalPublicId) : await tx.handoffSession.findUnique({
        where: { codeDigest: digest(input.code) },
        select: { id: true, receiptId: true, receipt: { select: { terminalId: true } } },
      });
      if (!target) missing();
      if (!await activeTerminal(tx, target.receipt.terminalId, terminalPublicId)) missing();
      const receipt = await lockReceipt(tx, target.receiptId);
      const session = await tx.handoffSession.findUniqueOrThrow({ where: { id: target.id } });
      const now = await databaseTime(tx);
      if (!receipt || receipt.claimedById || status(session, now).state !== 'WAITING') unavailable();
      const connections = await tx.handoffConnection.findMany({
        where: { sessionId: session.id }, select: { checkCode: true, approvedAt: true }, take: connectionLimit,
      });
      if (connections.length >= connectionLimit || connections.some((value) => value.approvedAt)) unavailable();
      if (code === undefined && connections.length >= tapConnectionLimit) {
        throw new ApiError(409, 'SALE_CODE_REQUIRED', 'Ask the cashier for the code for this sale.');
      }
      let checkCode: string;
      do { checkCode = String(randomInt(100_000_000)).padStart(8, '0'); }
      while (connections.some((value) => value.checkCode === checkCode));
      await tx.handoffConnection.create({
        data: { sessionId: session.id, proofDigest: digest(proof), checkCode },
      });
      return { ...status(session, now, { approvedAt: null }), checkCode } satisfies CustomerPairing;
    });
    return { ...data, proof };
  }

  async function browserConnection(tx: Prisma.TransactionClient, id: string, proof: string) {
    const connection = await tx.handoffConnection.findUnique({
      where: { proofDigest: digest(proof), sessionId: id },
      include: { session: { include: { receipt: { select: { terminalId: true } } } } },
    });
    if (!connection) missing();
    return connection;
  }

  async function customerStatus(id: string, proof: string): Promise<CustomerPairing> {
    const [connection, now] = await Promise.all([browserConnection(db, id, proof), databaseTime(db)]);
    const current = status(connection.session, now, connection);
    if (current.state === 'COMPLETED' && !connection.guestUntil) return { ...current, state: 'CANCELLED', checkCode: connection.checkCode };
    if (connection.guestUntil && connection.guestUntil <= now) return { ...current, state: 'EXPIRED', checkCode: connection.checkCode };
    return { ...current, checkCode: connection.checkCode };
  }

  async function complete(id: string, proof: string, actor?: Human): Promise<PairingCompletion> {
    const result = await db.$transaction(async (tx) => {
      const prior = await browserConnection(tx, id, proof);
      if (!prior.session.completedAt && !await activeTerminal(tx, prior.session.receipt.terminalId)) unavailable();
      const receipt = await lockReceipt(tx, prior.session.receiptId);
      if (!receipt) missing();
      const connection = await browserConnection(tx, id, proof);
      const now = await databaseTime(tx);
      const { session } = connection;
      if (session.cancelledAt || (!session.completedAt && session.expiresAt <= now)) unavailable();
      if (!connection.approvedAt) waiting();
      if (session.completedAt && (!connection.guestUntil || connection.guestUntil <= now)) unavailable();
      if (receipt.claimedById && (receipt.claimedById !== actor?.id || !connection.savedAt)) unavailable();

      const guestUntil = connection.guestUntil ?? new Date(now.getTime() + guestAccessMs);
      const save = Boolean(actor && !connection.savedAt);
      if (!session.completedAt) {
        await tx.handoffSession.update({ where: { id }, data: { completedAt: now } });
      }
      if (!connection.guestUntil || save) {
        await tx.handoffConnection.update({
          where: { id: connection.id }, data: { guestUntil, ...(save && { savedAt: now }) },
        });
      }
      if (save && actor) await receipts.assignLocked(tx, actor, receipt, now);
      return { receiptId: receipt.id, saved: save || Boolean(connection.savedAt), guestUntil: guestUntil.toISOString(), save };
    });
    if (result.save && actor) receipts.notifyClaim(actor.id);
    return { receiptId: result.receiptId, saved: result.saved, guestUntil: result.guestUntil };
  }

  return { start, staffStatus, staffSession, connect, customerStatus, complete };
}
