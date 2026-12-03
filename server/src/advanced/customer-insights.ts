import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../generated/prisma/client.js';
import { ApiError } from '../security.js';
import { localRange, zone } from './analytics.js';
import { actorFrom, dateOnly, paged, pagination, param, windowFor, write } from './common.js';
import { accrue } from './loyalty.js';

export function customerInsightsRoutes(db: PrismaClient, mutate: RequestHandler) {
  const routes = Router();

  routes.post('/loyalty/receipts/:id/accrual', mutate, async (req, res) => {
    const id = param(req, 'id');
    await write(db, req, res, 'LOYALTY_ACCRUED', null, (tx, actor) => accrue(tx, actor.id, id), undefined, true);
  });

  routes.get('/loyalty', async (req, res) => {
    const paging = pagination.parse(req.query);
    const ownerId = actorFrom(res).id;
    const { take, skip } = windowFor(paging);
    const [balances, recent] = await db.$transaction([
      db.$queryRaw<Array<{ merchantId: string; merchantName: string; points: string; cashback: string }>>`
        SELECT m.id AS "merchantId", m.name AS "merchantName",
               SUM(e."pointsDelta")::text AS points, SUM(e."cashbackDeltaTiyin")::text AS cashback
        FROM "tapora"."LoyaltyAward" a
        JOIN "tapora"."LoyaltyEntry" e ON e."awardId" = a.id
        JOIN "tapora"."Receipt" r ON r.id = a."receiptId"
        JOIN "tapora"."Merchant" m ON m.id = r."merchantId"
        WHERE a."ownerId" = ${ownerId}::uuid GROUP BY m.id, m.name ORDER BY m.name, m.id
      `,
      db.$queryRaw<Array<{
        id: string; merchantId: string; receiptId: string; source: string; occurredAt: Date;
        pointsDelta: bigint; cashbackDeltaTiyin: bigint;
      }>>`
        SELECT e.id, r."merchantId", r.id AS "receiptId", e.source, e."createdAt" AS "occurredAt",
               e."pointsDelta", e."cashbackDeltaTiyin"
        FROM "tapora"."LoyaltyEntry" e
        JOIN "tapora"."LoyaltyAward" a ON a.id = e."awardId"
        JOIN "tapora"."Receipt" r ON r.id = a."receiptId"
        WHERE a."ownerId" = ${ownerId}::uuid
        ORDER BY e."createdAt" DESC, e.id DESC LIMIT ${take} OFFSET ${skip}
      `,
    ], { isolationLevel: 'RepeatableRead' });
    res.json({
      simulated: true,
      balances: balances.map(({ cashback, ...row }) => ({ ...row, cashbackTiyin: cashback })),
      entries: paged(recent.map((row) => ({
        id: row.id, merchantId: row.merchantId, receiptId: row.receiptId,
        kind: row.source === 'EARN' ? 'EARN' : 'REFUND_REVERSAL', occurredAt: row.occurredAt,
        pointsDelta: row.pointsDelta.toString(), cashbackDeltaTiyin: row.cashbackDeltaTiyin.toString(),
      })), paging),
    });
  });

  routes.get('/offers', async (req, res) => {
    const paging = pagination.parse(req.query);
    const now = new Date();
    const rows = await db.partnerOffer.findMany({
      where: { active: true, startsAt: { lte: now }, endsAt: { gt: now } },
      orderBy: [{ endsAt: 'asc' }, { id: 'asc' }], ...windowFor(paging),
      include: { merchant: { select: { name: true } } },
    });
    res.json(paged(rows.map(({ merchant, ...offer }) => ({ ...offer, merchantName: merchant.name, simulated: true })), paging));
  });

  routes.get('/paper-savings', async (_req, res) => {
    const digitalReceiptCount = await db.receipt.count({ where: { claimedById: actorFrom(res).id } });
    res.json({
      digitalReceiptCount,
      potentialPaperLengthMm: digitalReceiptCount * 150,
      potentialPaperAreaMm2: digitalReceiptCount * 150 * 58,
      actualPaperSavedMm: null,
      assumption: { optionalCopyPerDigitalReceipt: 1, copyLengthMm: 150, copyWidthMm: 58 },
    });
  });

  routes.get('/assistant/consent', async (_req, res) => {
    const consent = await db.assistantConsent.findUnique({ where: { ownerId: actorFrom(res).id } });
    res.json({ enabled: consent?.enabled ?? false, updatedAt: consent?.updatedAt ?? null, providerConnected: false });
  });

  routes.put('/assistant/consent', mutate, async (req, res) => {
    const input = z.strictObject({ enabled: z.boolean() }).parse(req.body);
    await write(db, req, res, 'ASSISTANT_CONSENT_CHANGED', input, async (tx, actor) => {
      await tx.assistantConsent.upsert({
        where: { ownerId: actor.id }, update: input, create: { ownerId: actor.id, ...input },
      });
      return actor.id;
    });
  });

  routes.get('/assistant/context', async (req, res) => {
    const { month } = z.strictObject({ month: dateOnly.refine((day) => day.endsWith('-01')) }).parse(req.query);
    const ownerId = actorFrom(res).id;
    const data = await db.$transaction(async (tx) => {
      const [consent] = await tx.$queryRaw<Array<{ enabled: boolean }>>`
        SELECT enabled FROM "tapora"."AssistantConsent" WHERE "ownerId" = ${ownerId}::uuid FOR SHARE
      `;
      if (!consent?.enabled) throw new ApiError(403, 'CONSENT_REQUIRED', 'Enable assistant context sharing first.');
      const range = await localRange(tx, 'month', month);
      const rows = await tx.$queryRaw<Array<{ receiptCount: bigint; netTiyin: string }>>`
        SELECT COUNT(*) AS "receiptCount",
               COALESCE(SUM(r."totalTiyin" - COALESCE(f.refunded, 0)), 0)::text AS "netTiyin"
        FROM "tapora"."Receipt" r
        LEFT JOIN LATERAL (
          SELECT SUM(x."amountTiyin") AS refunded FROM "tapora"."Refund" x WHERE x."receiptId" = r.id
        ) f ON TRUE
        WHERE r."claimedById" = ${ownerId}::uuid AND r."occurredAt" >= ${range.start} AND r."occurredAt" < ${range.end}
      `;
      // Record access without persisting the aggregate or any prompt.
      await tx.advancedEvent.create({ data: { actorId: ownerId, resourceId: ownerId, action: 'ASSISTANT_CONTEXT_READ' } });
      const row = rows[0];
      return {
        month, timezone: zone, currency: 'UZS', providerConnected: false,
        summary: row && row.receiptCount >= 3n ? {
          receiptCount: Number(row.receiptCount), netSpendingTiyin: row.netTiyin,
        } : null,
      };
    });
    res.json(data);
  });

  return routes;
}
