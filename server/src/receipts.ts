import { Prisma, type PrismaClient } from './generated/prisma/client.js';
import { type ClaimChannel, type Handoff, type ReceiptInput, type ReceiptSummary } from '@tapora/shared';
import QRCode from 'qrcode';
import { ApiError, digest, randomClaimToken, type Actor, type Human, writers } from './security.js';

const receiptLabels = {
  merchant: { select: { name: true } },
  terminal: { select: { store: { select: { name: true } } } },
} satisfies Prisma.ReceiptInclude;

type ReceiptWithLabels = Prisma.ReceiptGetPayload<{ include: typeof receiptLabels }>;

function summary(receipt: ReceiptWithLabels): ReceiptSummary {
  return {
    id: receipt.id,
    merchantName: receipt.merchant.name,
    storeName: receipt.terminal.store.name,
    occurredAt: receipt.occurredAt.toISOString(),
    currency: 'UZS',
    isFiscal: false,
    totalTiyin: Number(receipt.totalTiyin),
  };
}

function notFound(): never {
  throw new ApiError(404, 'NOT_FOUND', 'Resource not found.');
}

function audit(merchantId: string, actor: Actor, action: Prisma.AuditLogUncheckedCreateInput['action'], resourceId: string) {
  return { merchantId, actorId: actor.id, actorType: actor.type, action, resourceId };
}

async function lockReceipt(tx: Prisma.TransactionClient, id: string, scope: Prisma.Sql) {
  const rows = await tx.$queryRaw<Array<{ id: string; merchantId: string; claimedById: string | null }>>(
    Prisma.sql`SELECT r.id, r."merchantId", r."claimedById" FROM "tapora"."Receipt" r
              WHERE r.id = ${id}::uuid AND ${scope} FOR UPDATE OF r`,
  );
  return rows[0];
}

async function databaseTime(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<Array<{ at: Date }>>`SELECT clock_timestamp() AS at`;
  const row = rows[0];
  if (!row) throw new Error('Database clock unavailable.');
  return row.at;
}

export function createReceiptService(db: PrismaClient, appOrigin: string, onClaim: (userId: string) => void) {
  async function ingest(actor: Actor, input: ReceiptInput, idempotencyKey: string) {
    const occurredAt = new Date(input.occurredAt);
    if (occurredAt.getTime() > Date.now() + 5 * 60_000) {
      throw new ApiError(422, 'INVALID_INPUT', 'Sale time cannot be more than five minutes ahead.');
    }
    if (actor.type === 'TERMINAL' && actor.id !== input.terminalId) notFound();
    const terminal = await db.terminal.findFirst({
      where: {
        id: input.terminalId,
        active: true,
        store: { active: true },
      },
      select: { id: true, merchantId: true, storeId: true },
    });
    if (!terminal) notFound();
    if (actor.type === 'USER') {
      const staff = await db.staffMembership.findUnique({
        where: { userId_merchantId: { userId: actor.id, merchantId: terminal.merchantId } },
      });
      if (!staff || !writers.includes(staff.role) || (staff.storeId && staff.storeId !== terminal.storeId)) notFound();
    }

    const paymentMethod = input.paymentMethod ?? 'UNKNOWN';
    const productIds = [...new Set(input.items.flatMap((item) => item.productId ? [item.productId] : []))];
    const extended = paymentMethod !== 'UNKNOWN' || productIds.length > 0;
    const requestHash = digest(JSON.stringify([
      extended ? 'v2' : 'v1', terminal.id, input.externalSaleId, occurredAt.toISOString(), input.currency, input.totalTiyin,
      extended
        ? input.items.map((item) => [item.name, item.quantity, item.unitPriceTiyin, item.productId ?? null])
        : input.items.map((item) => [item.name, item.quantity, item.unitPriceTiyin]),
      ...(extended ? [paymentMethod] : []),
    ]));
    const identity = { terminalId: terminal.id, externalSaleId: input.externalSaleId, idempotencyKey };
    const retryWhere = { terminalId_idempotencyKey: { terminalId: terminal.id, idempotencyKey } };
    function acknowledge(stored: { id: string; requestHash: string } | null) {
      if (!stored || stored.requestHash !== requestHash) {
        throw new ApiError(409, 'INGEST_CONFLICT', 'That terminal already used the sale ID or idempotency key.');
      }
      return { receiptId: stored.id, created: false, isFiscal: false as const };
    }
    try {
      return await db.$transaction(async (tx) => {
        const stored = await tx.receipt.findUnique({ where: retryWhere, select: { id: true, requestHash: true } });
        if (stored) return acknowledge(stored);
        const products = productIds.length > 0 ? await tx.product.findMany({
          where: { id: { in: productIds }, merchantId: terminal.merchantId },
          select: { id: true, comparableId: true, sharePrices: true },
        }) : [];
        if (products.length !== productIds.length) notFound();
        const verified = new Map(products.map((product) => [
          product.id, product.sharePrices ? product.comparableId : null,
        ]));
        const created = await tx.receipt.create({
          data: {
            ...identity,
            requestHash,
            occurredAt,
            merchantId: terminal.merchantId,
            paymentMethod,
            cashierId: actor.type === 'USER' ? actor.id : null,
            totalTiyin: BigInt(input.totalTiyin),
            items: {
              create: input.items.map((item, position) => ({
                name: item.name,
                quantity: item.quantity,
                position,
                productId: item.productId,
                comparableId: item.productId ? verified.get(item.productId) : undefined,
                unitPriceTiyin: BigInt(item.unitPriceTiyin),
                lineTotalTiyin: BigInt(item.unitPriceTiyin * item.quantity),
              })),
            },
          },
          select: { id: true },
        });
        await tx.auditLog.create({ data: audit(terminal.merchantId, actor, 'RECEIPT_INGESTED', created.id) });
        return { receiptId: created.id, created: true, isFiscal: false as const };
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
      return acknowledge(await db.receipt.findUnique({
        where: retryWhere, select: { id: true, requestHash: true },
      }));
    }
  }

  async function issue(actor: Human, receiptId: string, channel: ClaimChannel): Promise<Handoff> {
    const token = randomClaimToken();
    const url = new URL(channel === 'QR' ? '/claim' : '/pair', appOrigin);
    url.hash = `t=${token}`;
    const expiresAt = await db.$transaction(async (tx) => {
      const receipt = await lockReceipt(tx, receiptId, Prisma.sql`
        EXISTS (
          SELECT 1 FROM "tapora"."StaffMembership" m
          JOIN "tapora"."Terminal" t ON t.id = r."terminalId"
          JOIN "tapora"."Store" s ON s.id = t."storeId"
          WHERE m."merchantId" = r."merchantId" AND m."userId" = ${actor.id}::uuid
            AND t.active AND s.active AND (m."storeId" IS NULL OR m."storeId" = s.id)
        )
      `);
      if (!receipt) notFound();
      if (receipt.claimedById) throw new ApiError(409, 'ALREADY_CLAIMED', 'This receipt was already claimed.');
      const now = await databaseTime(tx);
      const expiry = new Date(now.getTime() + 5 * 60_000);
      await tx.claimToken.updateMany({
        where: { receiptId, consumedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now },
      });
      await tx.claimToken.create({ data: { receiptId, channel, digest: digest(token), expiresAt: expiry } });
      await tx.auditLog.create({ data: audit(receipt.merchantId, actor, 'CLAIM_ISSUED', receiptId) });
      return expiry;
    });
    const qrImage = channel === 'QR' ? await QRCode.toDataURL(url.href, { width: 288, margin: 3 }) : undefined;
    return { channel, url: url.href, expiresAt: expiresAt.toISOString(), ...(qrImage && { qrImage }) };
  }

  async function claim(actor: Human, secret: string, channel: ClaimChannel) {
    const tokenDigest = digest(secret);
    const receiptId = await db.$transaction(async (tx) => {
      const token = await tx.claimToken.findUnique({
        where: { digest: tokenDigest },
        select: { id: true, receiptId: true, channel: true },
      });
      if (!token || token.channel !== channel) notFound();
      const receipt = await lockReceipt(tx, token.receiptId, Prisma.sql`TRUE`);
      if (!receipt) notFound();
      const now = await databaseTime(tx);
      const consumed = await tx.claimToken.updateMany({
        where: { id: token.id, revokedAt: null, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (receipt.claimedById || consumed.count !== 1) {
        throw new ApiError(410, 'HANDOFF_UNAVAILABLE', 'This handoff expired or has already been used. Ask the cashier for help.');
      }
      await tx.user.upsert({ where: { id: actor.id }, create: { id: actor.id }, update: {} });
      await tx.receipt.update({ where: { id: receipt.id }, data: { claimedById: actor.id, claimedAt: now } });
      await tx.auditLog.create({ data: audit(receipt.merchantId, actor, 'RECEIPT_CLAIMED', receipt.id) });
      return receipt.id;
    });
    onClaim(actor.id);
    return { receiptId };
  }

  async function ownedBy(userId: string) {
    const receipts = await db.receipt.findMany({
      where: { claimedById: userId },
      include: receiptLabels,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    return receipts.map(summary);
  }

  async function ownedDetail(userId: string, receiptId: string) {
    const receipt = await db.receipt.findFirst({
      where: { id: receiptId, claimedById: userId },
      include: { ...receiptLabels, items: { orderBy: { position: 'asc' } } },
    });
    if (!receipt) notFound();
    return {
      ...summary(receipt),
      items: receipt.items.map((item) => ({
        position: item.position,
        name: item.name,
        quantity: item.quantity,
        unitPriceTiyin: Number(item.unitPriceTiyin),
        lineTotalTiyin: Number(item.lineTotalTiyin),
      })),
    };
  }

  async function forMerchant(merchantId: string, userId: string) {
    const receipts = await db.receipt.findMany({
      where: {
        merchantId,
        merchant: { memberships: { some: { userId, role: { in: ['OWNER', 'MANAGER'] } } } },
      },
      include: receiptLabels,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    return receipts.map((receipt) => ({
      ...summary(receipt),
      externalSaleId: receipt.externalSaleId,
      terminalId: receipt.terminalId,
      isClaimed: receipt.claimedById !== null,
    }));
  }

  return { ingest, issue, claim, ownedBy, ownedDetail, forMerchant };
}
