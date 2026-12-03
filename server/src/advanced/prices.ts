import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { uuid } from '@tapora/shared/validation';
import type { PrismaClient } from '../generated/prisma/client.js';
import { zone } from './analytics.js';
import { actorFrom, missing, paged, pagination, param, windowFor, write } from './common.js';

const gtin = z.string().trim().refine((value) => {
  if (!/^\d+$/.test(value) || ![8, 12, 13, 14].includes(value.length) || /^0+$/.test(value)) return false;
  const sum = [...value].reverse().reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return sum % 10 === 0;
}, 'Use a valid GTIN.').transform((value) => value.padStart(14, '0'));

export function verificationRoutes(db: PrismaClient, mutate: RequestHandler) {
  const routes = Router();

  routes.post('/comparables', mutate, async (req, res) => {
    const input = z.strictObject({
      gtin, name: z.string().trim().min(1).max(160), packageLabel: z.string().trim().min(1).max(100),
    }).parse(req.body);
    await write(db, req, res, 'COMPARABLE_VERIFIED', input, async (tx, actor) => {
      const row = await tx.comparableProduct.create({ data: { ...input, verifiedById: actor.id } });
      return row.id;
    }, { admin: true }, true);
  });

  routes.put('/products/:id/comparable', mutate, async (req, res) => {
    const productId = param(req, 'id');
    const input = z.strictObject({ comparableId: uuid.nullable() }).parse(req.body);
    await write(db, req, res, 'COMPARABLE_MAPPING_UPDATED', input, async (tx) => {
      if (input.comparableId && !await tx.comparableProduct.findUnique({ where: { id: input.comparableId } })) missing();
      const mapped = await tx.product.updateMany({ where: { id: productId }, data: input });
      if (!mapped.count) missing();
      return productId;
    }, { admin: true });
  });

  return routes;
}

export function priceRoutes(db: PrismaClient) {
  const routes = Router();

  routes.get('/price-history', async (req, res) => {
    const { productId, ...paging } = pagination.extend({ productId: uuid }).parse(req.query);
    const rows = await db.receiptItem.findMany({
      where: { productId, receipt: { claimedById: actorFrom(res).id } },
      select: {
        position: true, name: true, quantity: true, unitPriceTiyin: true,
        receipt: { select: { id: true, occurredAt: true, merchant: { select: { name: true } } } },
      },
      orderBy: [{ receipt: { occurredAt: 'desc' } }, { receiptId: 'desc' }, { position: 'asc' }],
      ...windowFor(paging),
    });
    res.json(paged(rows.map(({ receipt, ...row }) => ({
      ...row, receiptId: receipt.id, occurredAt: receipt.occurredAt, merchantName: receipt.merchant.name,
      unitPriceTiyin: Number(row.unitPriceTiyin),
    })), paging));
  });

  routes.get('/comparables', async (req, res) => {
    const { gtin: barcode, ...paging } = pagination.extend({ gtin: gtin.optional() }).parse(req.query);
    const rows = await db.comparableProduct.findMany({
      where: { gtin: barcode },
      select: { id: true, gtin: true, name: true, packageLabel: true, verifiedAt: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }], ...windowFor(paging),
    });
    res.json(paged(rows, paging));
  });

  routes.get('/comparables/:id/prices', async (req, res) => {
    const id = param(req, 'id');
    const product = await db.comparableProduct.findUnique({
      where: { id }, select: { id: true, gtin: true, name: true, packageLabel: true, verifiedAt: true },
    });
    if (!product) missing();
    const rows = await db.$queryRaw<Array<{
      storeId: string; storeName: string; merchantName: string;
      min: bigint; max: bigint; receiptCount: bigint; lastObservedDate: string;
    }>>`
      SELECT s.id AS "storeId", s.name AS "storeName", m.name AS "merchantName",
             MIN(i."unitPriceTiyin") AS min, MAX(i."unitPriceTiyin") AS max, COUNT(DISTINCT r.id) AS "receiptCount",
             to_char(MAX(r."occurredAt") AT TIME ZONE ${zone}, 'YYYY-MM-DD') AS "lastObservedDate"
      FROM "tapora"."ReceiptItem" i
      JOIN "tapora"."Product" p ON p.id = i."productId" AND p."merchantId" = i."merchantId" AND p."comparableId" = i."comparableId"
      JOIN "tapora"."Receipt" r ON r.id = i."receiptId" AND r."merchantId" = i."merchantId"
      JOIN "tapora"."Terminal" t ON t.id = r."terminalId"
      JOIN "tapora"."Store" s ON s.id = t."storeId" AND s."merchantId" = p."merchantId"
      JOIN "tapora"."Merchant" m ON m.id = s."merchantId"
      WHERE i."comparableId" = ${id}::uuid AND p.active AND p."sharePrices" AND s.active
        AND r."occurredAt" >= CURRENT_TIMESTAMP - INTERVAL '30 days' AND r."occurredAt" <= CURRENT_TIMESTAMP
      GROUP BY s.id, s.name, m.name HAVING COUNT(DISTINCT r.id) >= 3
      ORDER BY min ASC, s.id LIMIT 50
    `;
    res.json({
      product, currency: 'UZS', basis: 'PILOT_RECEIPT_OBSERVATIONS', windowDays: 30, minimumReceipts: 3,
      stores: rows.map(({ min, max, receiptCount, ...row }) => ({
        ...row, minUnitPriceTiyin: Number(min), maxUnitPriceTiyin: Number(max), receiptCount: Number(receiptCount),
      })),
    });
  });

  return routes;
}
