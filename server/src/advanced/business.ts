import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { identifier, uuid } from '@tapora/shared/validation';
import type { PrismaClient } from '../generated/prisma/client.js';
import { managers, requireRole } from '../security.js';
import { analytics, analyticsInput } from './analytics.js';
import {
  actorFrom, conflict, instant, lockSale, merchantFrom, missing, moneyInput,
  paged, pagination, param, windowFor, write,
} from './common.js';
import { attachment, reportPdf, reportWorkbook } from './documents.js';
import { programInput, refundTotal, reverseForRefund } from './loyalty.js';
import { queueCustomerNotice } from '../telegram/notices.js';
import { telegramRoutes } from './telegram.js';

const branchFields = z.strictObject({ name: z.string().trim().min(1).max(120), active: z.boolean() });
const productFields = z.strictObject({
  sku: identifier, name: z.string().trim().min(1).max(160), listPriceTiyin: moneyInput,
  active: z.boolean(), sharePrices: z.boolean(),
});
const inventoryInput = z.strictObject({
  storeId: uuid, productId: uuid, delta: z.number().int().min(-1_000_000).max(1_000_000).refine((value) => value !== 0),
  reason: z.enum(['OPENING', 'RESTOCK', 'SALE', 'RETURN', 'CORRECTION']),
});
const refundInput = z.strictObject({
  receiptId: uuid, externalRef: identifier, amountTiyin: moneyInput.refine((value) => value > 0),
  reason: z.enum(['RETURN', 'CANCELLED', 'PRICE_CORRECTION', 'OTHER']), occurredAt: instant,
});
const offerInput = z.strictObject({
  title: z.string().trim().min(1).max(120), description: z.string().trim().min(1).max(400),
  startsAt: instant, endsAt: instant, active: z.boolean().default(false),
}).refine((offer) => Date.parse(offer.startsAt) < Date.parse(offer.endsAt), { path: ['endsAt'] });

export function businessRoutes(db: PrismaClient, mutationLimit: RequestHandler, exportLimit: RequestHandler, telegramEnabled = false) {
  const routes = Router({ mergeParams: true });

  routes.use(async (req, res, next) => {
    await requireRole(db, actorFrom(res).id, merchantFrom(req), managers);
    next();
  });

  routes.get('/analytics', async (req, res) => {
    res.json(await analytics(db, merchantFrom(req), analyticsInput.parse(req.query), { userId: actorFrom(res).id }));
  });

  routes.get('/reports/sales', exportLimit, async (req, res) => {
    const { format, ...filter } = analyticsInput.extend({ format: z.enum(['pdf', 'xlsx']) }).parse(req.query);
    const report = await analytics(db, merchantFrom(req), filter, { userId: actorFrom(res).id });
    const body = await (format === 'pdf' ? reportPdf(report) : reportWorkbook(report));
    attachment(res, body, `tapora-sales-${report.startDate}.${format}`, format);
  });

  routes.get('/branches', async (req, res) => {
    const paging = pagination.parse(req.query);
    const rows = await db.store.findMany({
      where: { merchantId: merchantFrom(req) }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
      ...windowFor(paging), select: { id: true, name: true, active: true },
    });
    res.json(paged(rows, paging));
  });

  routes.post('/branches', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const input = branchFields.extend({ active: z.boolean().default(true) }).parse(req.body);
    await write(db, req, res, 'BRANCH_CREATED', input, async (tx) => {
      const row = await tx.store.create({ data: { ...input, merchantId } });
      return row.id;
    }, { merchantId }, true);
  });

  routes.patch('/branches/:id', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const id = param(req, 'id');
    const input = branchFields.partial().refine((value) => Object.keys(value).length > 0).parse(req.body);
    await write(db, req, res, 'BRANCH_UPDATED', input, async (tx) => {
      const result = await tx.store.updateMany({ where: { id, merchantId }, data: input });
      if (!result.count) missing();
      return id;
    }, { merchantId });
  });

  routes.get('/cashiers', async (req, res) => {
    const paging = pagination.parse(req.query);
    const rows = await db.staffMembership.findMany({
      where: { merchantId: merchantFrom(req), role: 'CASHIER' }, orderBy: { userId: 'asc' },
      select: { userId: true, storeId: true, role: true }, ...windowFor(paging),
    });
    res.json(paged(rows, paging));
  });

  routes.put('/cashiers/:userId', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const userId = param(req, 'userId');
    const input = z.strictObject({ storeId: uuid.nullable() }).parse(req.body);
    await write(db, req, res, 'CASHIER_ASSIGNED', input, async (tx) => {
      if (!await tx.user.findUnique({ where: { id: userId }, select: { id: true } })) missing();
      if (input.storeId && !await tx.store.findFirst({ where: { id: input.storeId, merchantId, active: true } })) missing();
      const assigned = await tx.$executeRaw`
        INSERT INTO "tapora"."StaffMembership" ("userId", "merchantId", role, "storeId")
        VALUES (${userId}::uuid, ${merchantId}::uuid, 'CASHIER', ${input.storeId}::uuid)
        ON CONFLICT ("userId", "merchantId") DO UPDATE SET "storeId" = EXCLUDED."storeId"
        WHERE "StaffMembership".role = 'CASHIER'
      `;
      if (!assigned) conflict('The account already has a management role.');
      return userId;
    }, { merchantId });
  });

  routes.delete('/cashiers/:userId', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const userId = param(req, 'userId');
    await write(db, req, res, 'CASHIER_REVOKED', null, async (tx) => {
      const result = await tx.staffMembership.deleteMany({ where: { userId, merchantId, role: 'CASHIER' } });
      if (!result.count) missing();
      return userId;
    }, { merchantId });
  });

  routes.get('/products', async (req, res) => {
    const paging = pagination.parse(req.query);
    const rows = await db.product.findMany({
      where: { merchantId: merchantFrom(req) }, orderBy: [{ sku: 'asc' }, { id: 'asc' }], ...windowFor(paging),
    });
    res.json(paged(rows.map((product) => ({ ...product, listPriceTiyin: Number(product.listPriceTiyin) })), paging));
  });

  routes.post('/products', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const input = productFields.extend({ active: z.boolean().default(true), sharePrices: z.boolean().default(false) }).parse(req.body);
    await write(db, req, res, 'PRODUCT_CREATED', input, async (tx) => {
      const row = await tx.product.create({ data: { ...input, merchantId, listPriceTiyin: BigInt(input.listPriceTiyin) } });
      return row.id;
    }, { merchantId }, true);
  });

  routes.patch('/products/:id', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const id = param(req, 'id');
    const input = productFields.partial().refine((value) => Object.keys(value).length > 0).parse(req.body);
    await write(db, req, res, 'PRODUCT_UPDATED', input, async (tx) => {
      const { listPriceTiyin, ...fields } = input;
      const result = await tx.product.updateMany({
        where: { id, merchantId }, data: { ...fields, ...(listPriceTiyin !== undefined && { listPriceTiyin: BigInt(listPriceTiyin) }) },
      });
      if (!result.count) missing();
      return id;
    }, { merchantId });
  });

  routes.get('/inventory', async (req, res) => {
    const { storeId, productId, ...paging } = pagination.extend({ storeId: uuid.optional(), productId: uuid.optional() }).parse(req.query);
    const rows = await db.inventoryStock.findMany({
      where: { merchantId: merchantFrom(req), storeId, productId },
      orderBy: [{ storeId: 'asc' }, { productId: 'asc' }], ...windowFor(paging),
    });
    res.json(paged(rows, paging));
  });

  routes.get('/inventory/movements', async (req, res) => {
    const { storeId, productId, ...paging } = pagination.extend({ storeId: uuid.optional(), productId: uuid.optional() }).parse(req.query);
    const rows = await db.inventoryMovement.findMany({
      where: { merchantId: merchantFrom(req), storeId, productId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...windowFor(paging),
    });
    res.json(paged(rows, paging));
  });

  routes.post('/inventory/movements', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const input = inventoryInput.parse(req.body);
    await write(db, req, res, 'INVENTORY_ADJUSTED', input, async (tx) => {
      const { storeId, productId, delta, reason } = input;
      const allowed = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT s.id FROM "tapora"."Store" s
        JOIN "tapora"."Product" p ON p."merchantId" = s."merchantId"
        WHERE s."merchantId" = ${merchantId}::uuid AND s.id = ${storeId}::uuid
          AND p.id = ${productId}::uuid AND s.active AND p.active
        FOR SHARE OF s, p
      `;
      if (!allowed.length) missing();
      await tx.$executeRaw`
        INSERT INTO "tapora"."InventoryStock" ("merchantId", "storeId", "productId")
        VALUES (${merchantId}::uuid, ${storeId}::uuid, ${productId}::uuid) ON CONFLICT DO NOTHING
      `;
      const updated = await tx.$executeRaw`
        UPDATE "tapora"."InventoryStock" SET quantity = quantity + ${delta}::int
        WHERE "merchantId" = ${merchantId}::uuid AND "storeId" = ${storeId}::uuid AND "productId" = ${productId}::uuid
          AND quantity::bigint + ${delta}::bigint BETWEEN 0 AND 2147483647
      `;
      if (!updated) conflict('The adjustment would put stock outside its supported range.');
      const movement = await tx.inventoryMovement.create({ data: { merchantId, storeId, productId, delta, reason } });
      return movement.id;
    }, { merchantId }, true);
  });

  routes.get('/refunds', async (req, res) => {
    const { receiptId, ...paging } = pagination.extend({ receiptId: uuid.optional() }).parse(req.query);
    const rows = await db.refund.findMany({
      where: { merchantId: merchantFrom(req), receiptId }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], ...windowFor(paging),
    });
    res.json(paged(rows.map((refund) => ({ ...refund, amountTiyin: Number(refund.amountTiyin) })), paging));
  });

  routes.post('/refunds', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const input = refundInput.parse(req.body);
    await write(db, req, res, 'REFUND_RECORDED', input, async (tx) => {
      const sale = await lockSale(tx, input.receiptId, { merchantId });
      const occurredAt = new Date(input.occurredAt);
      if (occurredAt < sale.occurredAt || occurredAt.getTime() > Date.now() + 5 * 60_000) {
        throw new z.ZodError([{ code: 'custom', path: ['occurredAt'], message: 'Refund must follow the sale and cannot be in the future.' }]);
      }
      const amountTiyin = BigInt(input.amountTiyin);
      const remaining = sale.totalTiyin - await refundTotal(tx, sale.id) - amountTiyin;
      if (remaining < 0n) conflict('Refunds cannot exceed the sale total.');
      const refund = await tx.refund.create({ data: { ...input, merchantId, amountTiyin, occurredAt } });
      await reverseForRefund(tx, sale.id, refund.id, remaining);
      if (telegramEnabled && sale.claimedById) await queueCustomerNotice(tx, sale.claimedById, 'REFUND', refund.id);
      return refund.id;
    }, { merchantId }, true);
  });

  routes.get('/loyalty/program', async (req, res) => {
    const program = await db.loyaltyProgram.findUnique({ where: { merchantId: merchantFrom(req) } });
    res.json(program && { ...program, spendUnitTiyin: Number(program.spendUnitTiyin), simulated: true });
  });

  routes.put('/loyalty/program', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const input = programInput.parse(req.body);
    await write(db, req, res, 'LOYALTY_CONFIGURED', input, async (tx) => {
      const terms = { ...input, spendUnitTiyin: BigInt(input.spendUnitTiyin) };
      await tx.loyaltyProgram.upsert({ where: { merchantId }, create: { ...terms, merchantId }, update: terms });
      return merchantId;
    }, { merchantId });
  });

  routes.get('/offers', async (req, res) => {
    const paging = pagination.parse(req.query);
    const rows = await db.partnerOffer.findMany({
      where: { merchantId: merchantFrom(req) }, orderBy: [{ startsAt: 'desc' }, { id: 'desc' }], ...windowFor(paging),
    });
    res.json(paged(rows.map((offer) => ({ ...offer, simulated: true })), paging));
  });

  routes.post('/offers', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const input = offerInput.parse(req.body);
    await write(db, req, res, 'OFFER_CREATED', input, async (tx) => {
      const { startsAt, endsAt } = input;
      const row = await tx.partnerOffer.create({
        data: { ...input, merchantId, startsAt: new Date(startsAt), endsAt: new Date(endsAt) },
      });
      return row.id;
    }, { merchantId }, true);
  });

  routes.patch('/offers/:id', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const id = param(req, 'id');
    const input = z.strictObject({ active: z.boolean() }).parse(req.body);
    await write(db, req, res, 'OFFER_STATUS_CHANGED', input, async (tx) => {
      if (!(await tx.partnerOffer.updateMany({ where: { id, merchantId }, data: input })).count) missing();
      return id;
    }, { merchantId });
  });

  routes.get('/activity', async (req, res) => {
    const paging = pagination.parse(req.query);
    const events = await db.advancedEvent.findMany({
      where: { merchantId: merchantFrom(req) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...windowFor(paging),
    });
    res.json(paged(events, paging));
  });

  routes.use('/telegram', telegramRoutes(db, mutationLimit));
  return routes;
}
