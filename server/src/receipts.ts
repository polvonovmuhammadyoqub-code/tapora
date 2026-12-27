import { Prisma, type PrismaClient } from './generated/prisma/client.js';
import { type CheckoutProduct, type ClaimChannel, type Handoff, type ReceiptInput, type ReceiptSummary, type ShopMenu } from '@tapora/shared';
import QRCode from 'qrcode';
import { ApiError, digest, ensureUser, randomClaimToken, type Actor, type Human } from './security.js';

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

export async function lockReceipt(tx: Prisma.TransactionClient, id: string, scope: Prisma.Sql = Prisma.sql`TRUE`) {
  const rows = await tx.$queryRaw<Array<{ id: string; merchantId: string; claimedById: string | null }>>(
    Prisma.sql`SELECT r.id, r."merchantId", r."claimedById" FROM "tapora"."Receipt" r
              WHERE r.id = ${id}::uuid AND ${scope} FOR UPDATE OF r`,
  );
  return rows[0];
}

export async function databaseTime(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<Array<{ at: Date }>>`SELECT clock_timestamp() AS at`;
  const row = rows[0];
  if (!row) throw new Error('Database clock unavailable.');
  return row.at;
}

export async function authorizedTerminal(tx: Prisma.TransactionClient, actor: Actor, terminalId: string) {
  const terminals = await tx.$queryRaw<Array<{ id: string; merchantId: string; storeId: string; publicId: string }>>`
    SELECT t.id, t."merchantId", t."storeId", t."publicId"
    FROM "tapora"."Terminal" t JOIN "tapora"."Store" s ON (s.id, s."merchantId") = (t."storeId", t."merchantId")
    JOIN "tapora"."Merchant" m ON m.id = t."merchantId"
    WHERE t.id = ${terminalId}::uuid AND t.active AND s.active AND m."suspendedAt" IS NULL
      AND (${actor.type} = 'USER' OR (t.id = ${actor.id}::uuid AND t."credentialHash" = ${actor.type === 'TERMINAL' ? actor.credentialHash : null}))
    FOR SHARE OF t, s, m
  `;
  const terminal = terminals[0];
  if (!terminal) notFound();
  if (actor.type === 'USER') {
    const rows = await tx.$queryRaw<Array<{ userId: string }>>`
      SELECT sm."userId" FROM "tapora"."StaffMembership" sm JOIN "tapora"."User" u ON u.id = sm."userId"
      WHERE sm."merchantId" = ${terminal.merchantId}::uuid AND sm."userId" = ${actor.id}::uuid
        AND (sm."storeId" IS NULL OR sm."storeId" = ${terminal.storeId}::uuid) AND u."suspendedAt" IS NULL FOR SHARE OF sm, u
    `;
    if (!rows.length) notFound();
  }
  return terminal;
}

export function createReceiptService(
  db: PrismaClient, appOrigin: string, onClaim: (userId: string) => void,
  queueClaim?: (tx: Prisma.TransactionClient, userId: string, receiptId: string) => Promise<void>,
) {
  async function assignLocked(tx: Prisma.TransactionClient, actor: Human, receipt: {
    id: string; merchantId: string;
  }, at: Date) {
    await ensureUser(tx, actor.id);
    await tx.receipt.update({ where: { id: receipt.id }, data: { claimedById: actor.id, claimedAt: at } });
    await tx.auditLog.create({ data: audit(receipt.merchantId, actor, 'RECEIPT_CLAIMED', receipt.id) });
    await queueClaim?.(tx, actor.id, receipt.id);
  }

  async function checkoutProducts(actor: Human, terminalId: string): Promise<CheckoutProduct[]> {
    return db.$transaction(async (tx) => {
      const terminal = await authorizedTerminal(tx, actor, terminalId);
      const products = await tx.product.findMany({
        where: { merchantId: terminal.merchantId, active: true },
        select: { id: true, name: true, sku: true, listPriceTiyin: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 100,
      });
      return products.map((product) => ({ ...product, listPriceTiyin: Number(product.listPriceTiyin) }));
    });
  }

  async function ingest(actor: Actor, input: ReceiptInput, idempotencyKey: string) {
    const occurredAt = new Date(input.occurredAt);
    if (occurredAt.getTime() > Date.now() + 5 * 60_000) {
      throw new ApiError(422, 'INVALID_INPUT', 'Sale time cannot be more than five minutes ahead.');
    }
    const paymentMethod = input.paymentMethod ?? 'UNKNOWN';
    const productIds = [...new Set(input.items.flatMap((item) => item.productId ? [item.productId] : []))];
    const extended = paymentMethod !== 'UNKNOWN' || productIds.length > 0;
    const requestHash = digest(JSON.stringify([
      extended ? 'v2' : 'v1', input.terminalId, input.externalSaleId, occurredAt.toISOString(), input.currency, input.totalTiyin,
      extended
        ? input.items.map((item) => [item.name, item.quantity, item.unitPriceTiyin, item.productId ?? null])
        : input.items.map((item) => [item.name, item.quantity, item.unitPriceTiyin]),
      ...(extended ? [paymentMethod] : []),
    ]));
    const identity = { terminalId: input.terminalId, externalSaleId: input.externalSaleId, idempotencyKey };
    const retryWhere = { terminalId_idempotencyKey: { terminalId: input.terminalId, idempotencyKey } };
    function acknowledge(stored: { id: string; requestHash: string } | null) {
      if (!stored || stored.requestHash !== requestHash) {
        throw new ApiError(409, 'INGEST_CONFLICT', 'That terminal already used the sale ID or idempotency key.');
      }
      return { receiptId: stored.id, created: false, isFiscal: false as const };
    }
    try {
      return await db.$transaction(async (tx) => {
        const terminal = await authorizedTerminal(tx, actor, input.terminalId);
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
      return db.$transaction(async (tx) => {
        await authorizedTerminal(tx, actor, input.terminalId);
        return acknowledge(await tx.receipt.findUnique({
          where: retryWhere, select: { id: true, requestHash: true },
        }));
      });
    }
  }

  async function issue(actor: Human, receiptId: string, channel: ClaimChannel): Promise<Handoff> {
    const token = randomClaimToken();
    const url = new URL(channel === 'QR' ? '/claim' : '/pair', appOrigin);
    url.hash = `t=${token}`;
    const qrImage = channel === 'QR' ? await QRCode.toDataURL(url.href, { width: 288, margin: 3 }) : undefined;
    const expiresAt = await db.$transaction(async (tx) => {
      const target = await tx.receipt.findUnique({ where: { id: receiptId }, select: { terminalId: true } });
      if (!target) notFound();
      const terminal = await authorizedTerminal(tx, actor, target.terminalId);
      const receipt = await lockReceipt(tx, receiptId, Prisma.sql`r."merchantId" = ${terminal.merchantId}::uuid`);
      if (!receipt) notFound();
      if (receipt.claimedById) throw new ApiError(409, 'ALREADY_CLAIMED', 'This receipt was already claimed.');
      const now = await databaseTime(tx);
      if (await tx.handoffSession.findFirst({ where: {
        receiptId, OR: [{ completedAt: { not: null } }, { cancelledAt: null, expiresAt: { gt: now } }],
      }, select: { id: true } })) {
        throw new ApiError(409, 'HANDOFF_CONFLICT', 'This receipt uses a checkout pairing session.');
      }
      const expiry = new Date(now.getTime() + 5 * 60_000);
      await tx.claimToken.updateMany({
        where: { receiptId, consumedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.claimToken.create({ data: { receiptId, channel, digest: digest(token), expiresAt: expiry } });
      await tx.auditLog.create({ data: audit(receipt.merchantId, actor, 'CLAIM_ISSUED', receiptId) });
      return expiry;
    });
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
      if (!await tx.merchant.findUnique({ where: { id: receipt.merchantId, suspendedAt: null }, select: { id: true } })) notFound();
      const now = await databaseTime(tx);
      const consumed = await tx.claimToken.updateMany({
        where: { id: token.id, revokedAt: null, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (receipt.claimedById || consumed.count !== 1) {
        throw new ApiError(410, 'HANDOFF_UNAVAILABLE', 'This handoff expired or has already been used. Ask the cashier for help.');
      }
      await assignLocked(tx, actor, receipt, now);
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

  async function ownedDetail(userId: string, receiptId: string, client: Prisma.TransactionClient = db) {
    return detailForScope(client, Prisma.sql`r.id = ${receiptId}::uuid AND r."claimedById" = ${userId}::uuid`);
  }

  const guestScope = (sessionId: string, proofDigest: string) => Prisma.sql`r."claimedById" IS NULL AND EXISTS (
      SELECT 1 FROM "tapora"."HandoffSession" h
      JOIN "tapora"."HandoffConnection" c ON c."sessionId" = h.id
      WHERE h.id = ${sessionId}::uuid AND h."receiptId" = r.id AND h."completedAt" IS NOT NULL
        AND c."proofDigest" = ${proofDigest} AND c."guestUntil" > clock_timestamp() AND c."savedAt" IS NULL
    )`;

  async function guestDetail(sessionId: string, proofDigest: string) {
    return detailForScope(db, guestScope(sessionId, proofDigest));
  }

  async function guestMenu(sessionId: string, proofDigest: string) {
    return menuForScope(guestScope(sessionId, proofDigest));
  }

  async function ownedMenu(userId: string, receiptId: string) {
    return menuForScope(Prisma.sql`r.id = ${receiptId}::uuid AND r."claimedById" = ${userId}::uuid`);
  }

  // Lists only what the shop chose to show: active products with price sharing on, and offers running now.
  async function menuForScope(scope: Prisma.Sql): Promise<ShopMenu> {
    const [shop] = await db.$queryRaw<Array<{ merchantId: string; suspended: boolean; now: Date }>>`
      SELECT r."merchantId", m."suspendedAt" IS NOT NULL AS suspended, clock_timestamp() AS now
      FROM "tapora"."Receipt" r JOIN "tapora"."Merchant" m ON m.id = r."merchantId"
      WHERE ${scope}
    `;
    if (!shop) notFound();
    if (shop.suspended) return { products: [], offers: [] };
    const { merchantId, now } = shop;
    const [products, offers] = await Promise.all([
      db.product.findMany({
        where: { merchantId, active: true, sharePrices: true },
        select: { id: true, name: true, listPriceTiyin: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 100,
      }),
      db.partnerOffer.findMany({
        where: { merchantId, active: true, startsAt: { lte: now }, endsAt: { gt: now } },
        select: { id: true, title: true, description: true, endsAt: true },
        orderBy: [{ endsAt: 'asc' }, { id: 'asc' }], take: 5,
      }),
    ]);
    return {
      products: products.map((product) => ({ ...product, listPriceTiyin: Number(product.listPriceTiyin) })),
      offers: offers.map((offer) => ({ ...offer, endsAt: offer.endsAt.toISOString(), simulated: true })),
    };
  }

  async function detailForScope(client: Prisma.TransactionClient, scope: Prisma.Sql) {
    const rows = await client.$queryRaw<Array<{
      id: string; merchantName: string; storeName: string; occurredAt: Date; totalTiyin: bigint;
      position: number | null; name: string | null; quantity: number | null;
      unitPriceTiyin: bigint | null; lineTotalTiyin: bigint | null;
    }>>`
      SELECT r.id, m.name AS "merchantName", s.name AS "storeName", r."occurredAt", r."totalTiyin",
             i.position, i.name, i.quantity, i."unitPriceTiyin", i."lineTotalTiyin"
      FROM "tapora"."Receipt" r
      JOIN "tapora"."Merchant" m ON m.id = r."merchantId"
      JOIN "tapora"."Terminal" t ON t.id = r."terminalId"
      JOIN "tapora"."Store" s ON s.id = t."storeId"
      LEFT JOIN "tapora"."ReceiptItem" i ON i."receiptId" = r.id
      WHERE ${scope}
      ORDER BY i.position
    `;
    const [receipt] = rows;
    if (!receipt) notFound();
    return {
      id: receipt.id, merchantName: receipt.merchantName, storeName: receipt.storeName,
      currency: 'UZS' as const, isFiscal: false as const,
      occurredAt: receipt.occurredAt.toISOString(), totalTiyin: Number(receipt.totalTiyin),
      items: rows.flatMap(({ position, name, quantity, unitPriceTiyin, lineTotalTiyin }) =>
        position === null || name === null || quantity === null ? [] : [{
          position, name, quantity,
          unitPriceTiyin: Number(unitPriceTiyin), lineTotalTiyin: Number(lineTotalTiyin),
        }],
      ),
    };
  }

  async function forMerchant(merchantId: string, userId: string) {
    const receipts = await db.receipt.findMany({
      where: {
        merchantId,
        merchant: { suspendedAt: null, memberships: { some: { userId, role: { in: ['OWNER', 'MANAGER'] } } } },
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

  return { ingest, checkoutProducts, issue, claim, ownedBy, ownedDetail, forMerchant, assignLocked, notifyClaim: onClaim, guestDetail, guestMenu, ownedMenu };
}
