import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { paymentMethod, uuid } from '@tapora/shared/validation';
import type { ReceiptDetail } from '@tapora/shared';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { localDays, zone } from './analytics.js';
import { actorFrom, dateOnly, missing, paged, pagination, param, windowFor, write, type Db } from './common.js';
import { attachment, receiptPdf } from './documents.js';

const receiptQuery = pagination.extend({
  q: z.string().trim().min(1).max(100).optional(),
  from: dateOnly.optional(), to: dateOnly.optional(),
  merchantId: uuid.optional(), categoryId: uuid.optional(), paymentMethod: paymentMethod.optional(),
}).refine((value) => !value.from || !value.to || value.from < value.to, { path: ['to'] });

export const spendingRange = z.strictObject({ from: dateOnly, to: dateOnly })
  .refine(({ from, to }) => {
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    return days > 0 && days <= 366;
  }, { path: ['to'] });

const searchPattern = (text: string) => text.replace(/[\\%_]/g, '\\$&');
const labelFields = {
  merchant: { select: { name: true } },
  terminal: { select: { store: { select: { name: true } } } },
  category: { select: { category: { select: { id: true, name: true } } } },
} satisfies Prisma.ReceiptInclude;
type ReceiptLabels = Prisma.ReceiptGetPayload<{ include: typeof labelFields }>;

function receiptSummary(row: ReceiptLabels) {
  return {
    id: row.id, merchantId: row.merchantId, merchantName: row.merchant.name, storeName: row.terminal.store.name,
    currency: 'UZS' as const, isFiscal: false as const, occurredAt: row.occurredAt.toISOString(),
    paymentMethod: row.paymentMethod, totalTiyin: Number(row.totalTiyin), category: row.category?.category ?? null,
  };
}

export async function listOwnedReceipts(db: Db, ownerId: string, query: z.infer<typeof receiptQuery>) {
  const { q, from, to, categoryId, merchantId, paymentMethod: method, ...paging } = query;
  const range = from || to ? await localDays(db, from ?? '1900-01-01', to ?? '2200-12-31') : undefined;
  const match = q ? { contains: searchPattern(q), mode: 'insensitive' as const } : undefined;
  const rows = await db.receipt.findMany({
    where: {
      claimedById: ownerId, merchantId, paymentMethod: method,
      ...(categoryId && { category: { is: { categoryId, ownerId } } }),
      ...(range && { occurredAt: { gte: from ? range.start : undefined, lt: to ? range.end : undefined } }),
      ...(match && { OR: [
        { merchant: { name: match } }, { terminal: { store: { name: match } } },
        { externalSaleId: match }, { items: { some: { name: match } } },
      ] }),
    },
    include: labelFields,
    orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], ...windowFor(paging),
  });
  return paged(rows.map(receiptSummary), paging);
}

export async function ownedReceiptDetails(db: Db, ownerId: string, receiptId: string) {
  const row = await db.receipt.findFirst({
    where: { id: receiptId, claimedById: ownerId },
    include: {
      ...labelFields, refunds: { select: { amountTiyin: true } },
      items: { orderBy: { position: 'asc' } },
    },
  });
  if (!row) missing();
  const refunded = row.refunds.reduce((sum, item) => sum + item.amountTiyin, 0n);
  return {
    ...receiptSummary(row), refundTiyin: Number(refunded), netTiyin: Number(row.totalTiyin - refunded),
    items: row.items.map(({ position, name, quantity, productId, comparableId, unitPriceTiyin, lineTotalTiyin }) => ({
      position, name, quantity, productId, comparableId, unitPriceTiyin: Number(unitPriceTiyin), lineTotalTiyin: Number(lineTotalTiyin),
    })),
  };
}

type OwnerDetail = (ownerId: string, receiptId: string) => Promise<ReceiptDetail>;

export function customerReceiptRoutes(
  db: PrismaClient, ownerDetail: OwnerDetail, mutate: RequestHandler, exportLimit: RequestHandler,
) {
  const routes = Router();

  routes.get('/receipts', async (req, res) => {
    res.json(await listOwnedReceipts(db, actorFrom(res).id, receiptQuery.parse(req.query)));
  });

  routes.get('/receipts/:id', async (req, res) => {
    res.json(await ownedReceiptDetails(db, actorFrom(res).id, param(req, 'id')));
  });

  routes.get('/receipts/:id/pdf', exportLimit, async (req, res) => {
    const receipt = await ownerDetail(actorFrom(res).id, param(req, 'id'));
    attachment(res, await receiptPdf(receipt), `tapora-receipt-${receipt.id}.pdf`, 'pdf');
  });

  routes.get('/categories', async (req, res) => {
    const paging = pagination.parse(req.query);
    const rows = await db.spendingCategory.findMany({
      where: { ownerId: actorFrom(res).id }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
      ...windowFor(paging), select: { id: true, name: true },
    });
    res.json(paged(rows, paging));
  });

  routes.post('/categories', mutate, async (req, res) => {
    const input = z.strictObject({ name: z.string().trim().min(1).max(80) }).parse(req.body);
    await write(db, req, res, 'CATEGORY_CREATED', input, async (tx, actor) => {
      const row = await tx.spendingCategory.create({ data: { ownerId: actor.id, ...input } });
      return row.id;
    }, undefined, true);
  });

  routes.put('/receipts/:id/category', mutate, async (req, res) => {
    const id = param(req, 'id');
    const input = z.strictObject({ categoryId: uuid.nullable() }).parse(req.body);
    await write(db, req, res, 'RECEIPT_CATEGORIZED', input, async (tx, actor) => {
      if (!await tx.receipt.findFirst({ where: { id, claimedById: actor.id }, select: { id: true } })) missing();
      const { categoryId } = input;
      if (categoryId === null) {
        await tx.receiptCategory.deleteMany({ where: { receiptId: id, ownerId: actor.id } });
      } else {
        if (!await tx.spendingCategory.findFirst({ where: { id: categoryId, ownerId: actor.id }, select: { id: true } })) missing();
        await tx.receiptCategory.upsert({
          where: { receiptId: id }, update: { categoryId },
          create: { receiptId: id, ownerId: actor.id, categoryId },
        });
      }
      return id;
    });
  });

  routes.get('/spending', async (req, res) => {
    res.json(await ownedSpending(db, actorFrom(res).id, spendingRange.parse(req.query)));
  });

  return routes;
}

export async function ownedSpending(db: Db, ownerId: string, input: z.infer<typeof spendingRange>) {
  const { start, end } = await localDays(db, input.from, input.to);
  const rows = await db.$queryRaw<Array<{
    categoryId: string | null; name: string | null; receiptCount: bigint; gross: string; refunded: string;
  }>>`
    SELECT c.id AS "categoryId", c.name, COUNT(*) AS "receiptCount", SUM(r."totalTiyin")::text AS gross,
           COALESCE(SUM(f.refunded), 0)::text AS refunded
    FROM "tapora"."Receipt" r
    LEFT JOIN "tapora"."ReceiptCategory" rc ON rc."receiptId" = r.id AND rc."ownerId" = r."claimedById"
    LEFT JOIN "tapora"."SpendingCategory" c ON c.id = rc."categoryId" AND c."ownerId" = rc."ownerId"
    LEFT JOIN LATERAL (
      SELECT SUM(amount."amountTiyin") AS refunded FROM "tapora"."Refund" amount WHERE amount."receiptId" = r.id
    ) f ON TRUE
    WHERE r."claimedById" = ${ownerId}::uuid AND r."occurredAt" >= ${start} AND r."occurredAt" < ${end}
    GROUP BY c.id, c.name ORDER BY c.name NULLS LAST, c.id
  `;
  let gross = 0n;
  let refunded = 0n;
  let receiptCount = 0;
  const categories = rows.map((row) => {
    gross += BigInt(row.gross);
    refunded += BigInt(row.refunded);
    receiptCount += Number(row.receiptCount);
    return {
      categoryId: row.categoryId, name: row.name, receiptCount: Number(row.receiptCount),
      grossTiyin: row.gross, refundTiyin: row.refunded, netTiyin: (BigInt(row.gross) - BigInt(row.refunded)).toString(),
    };
  });
  return {
    ...input, timezone: zone, currency: 'UZS', receiptCount, categories,
    grossTiyin: gross.toString(), refundTiyin: refunded.toString(), netTiyin: (gross - refunded).toString(),
  };
}
