import { z } from 'zod';
import { uuid } from '@tapora/shared/validation';
import type { PaymentMethod, PrismaClient } from '../generated/prisma/client.js';
import { managers, requireRole } from '../security.js';
import { dateOnly, type Db, missing } from './common.js';

export const zone = 'Asia/Tashkent';
export const analyticsInput = z.strictObject({
  period: z.enum(['day', 'week', 'month', 'year']),
  date: dateOnly,
  storeId: uuid.optional(),
  cashierId: uuid.optional(),
});

export type AnalyticsInput = z.infer<typeof analyticsInput>;
export type AnalyticsReport = Awaited<ReturnType<typeof analytics>>;

export async function localRange(tx: Db, grain: AnalyticsInput['period'], day: string) {
  const result = await tx.$queryRaw<Array<{ start: Date; end: Date; startDay: string; endDay: string }>>`
    WITH calendar AS (
      SELECT date_trunc(${grain}, ${day}::date::timestamp) AS lo, ('1 ' || ${grain})::interval AS size
    )
    SELECT lo AT TIME ZONE ${zone} AS start, (lo + size) AT TIME ZONE ${zone} AS "end",
           to_char(lo, 'YYYY-MM-DD') AS "startDay", to_char(lo + size, 'YYYY-MM-DD') AS "endDay"
    FROM calendar
  `;
  if (!result[0]) throw new Error('Calendar range unavailable.');
  return result[0];
}

export async function localDays(tx: Db, from: string, to: string) {
  const result = await tx.$queryRaw<Array<{ start: Date; end: Date }>>`
    SELECT ${from}::date::timestamp AT TIME ZONE ${zone} AS start,
           ${to}::date::timestamp AT TIME ZONE ${zone} AS "end"
  `;
  if (!result[0]) throw new Error('Calendar range unavailable.');
  return result[0];
}

export async function analytics(
  db: PrismaClient, merchantId: string, filter: AnalyticsInput, access: { userId: string; ownerOnly?: boolean },
) {
  return db.$transaction(async (tx) => {
    await requireRole(tx, access.userId, merchantId, access.ownerOnly ? ['OWNER'] : managers);
    if (filter.storeId && !await tx.store.findFirst({ where: { id: filter.storeId, merchantId }, select: { id: true } })) missing();
    const range = await localRange(tx, filter.period, filter.date);
    const { start, end } = range;
    const storeId = filter.storeId ?? null;
    const cashierId = filter.cashierId ?? null;
    const methods = await tx.$queryRaw<Array<{
        method: PaymentMethod; gross: string; refunded: string; sales: bigint; refunds: bigint;
      }>>`
        WITH activity AS (
          SELECT r."paymentMethod" AS method, r."totalTiyin" AS gross, 0::bigint AS refunded, 1 AS sales, 0 AS refunds
          FROM "tapora"."Receipt" r JOIN "tapora"."Terminal" t ON t.id = r."terminalId"
          WHERE r."merchantId" = ${merchantId}::uuid AND r."occurredAt" >= ${start} AND r."occurredAt" < ${end}
            AND (${storeId}::uuid IS NULL OR t."storeId" = ${storeId}::uuid)
            AND (${cashierId}::uuid IS NULL OR r."cashierId" = ${cashierId}::uuid)
          UNION ALL
          SELECT r."paymentMethod", 0::bigint, f."amountTiyin", 0, 1
          FROM "tapora"."Refund" f
          JOIN "tapora"."Receipt" r ON (r.id, r."merchantId") = (f."receiptId", f."merchantId")
          JOIN "tapora"."Terminal" t ON t.id = r."terminalId"
          WHERE f."merchantId" = ${merchantId}::uuid AND f."occurredAt" >= ${start} AND f."occurredAt" < ${end}
            AND (${storeId}::uuid IS NULL OR t."storeId" = ${storeId}::uuid)
            AND (${cashierId}::uuid IS NULL OR r."cashierId" = ${cashierId}::uuid)
        )
        SELECT method, SUM(gross)::text AS gross, SUM(refunded)::text AS refunded,
               SUM(sales) AS sales, SUM(refunds) AS refunds
        FROM activity GROUP BY method ORDER BY method::text COLLATE "C"
      `;
    const products = await tx.$queryRaw<Array<{ productId: string | null; name: string; units: bigint; gross: string; transactions: bigint }>>`
        SELECT i."productId", COALESCE(p.name, i.name) AS name,
               SUM(i.quantity) AS units, SUM(i."lineTotalTiyin")::text AS gross, COUNT(DISTINCT r.id) AS transactions
        FROM "tapora"."Receipt" r
        JOIN "tapora"."ReceiptItem" i ON i."receiptId" = r.id AND i."merchantId" = r."merchantId"
        JOIN "tapora"."Terminal" t ON t.id = r."terminalId"
        LEFT JOIN "tapora"."Product" p ON p.id = i."productId" AND p."merchantId" = i."merchantId"
        WHERE r."merchantId" = ${merchantId}::uuid AND r."occurredAt" >= ${start} AND r."occurredAt" < ${end}
          AND (${storeId}::uuid IS NULL OR t."storeId" = ${storeId}::uuid)
          AND (${cashierId}::uuid IS NULL OR r."cashierId" = ${cashierId}::uuid)
        GROUP BY i."productId", COALESCE(p.name, i.name)
        ORDER BY SUM(i."lineTotalTiyin") DESC, name, i."productId" LIMIT 100
      `;

    let revenue = 0n;
    let refundTotal = 0n;
    let transactionCount = 0n;
    let refundCount = 0n;
    const paymentMethods = methods.map((row) => {
      const gross = BigInt(row.gross);
      const refunded = BigInt(row.refunded);
      revenue += gross;
      refundTotal += refunded;
      transactionCount += row.sales;
      refundCount += row.refunds;
      return {
        paymentMethod: row.method, transactionCount: Number(row.sales), refundCount: Number(row.refunds),
        revenueTiyin: row.gross, refundTiyin: row.refunded, netSalesTiyin: (gross - refunded).toString(),
      };
    });
    return {
      period: filter.period, timezone: zone, startDate: range.startDay, endDateExclusive: range.endDay,
      currency: 'UZS' as const,
      revenueTiyin: revenue.toString(), refundTiyin: refundTotal.toString(),
      netSalesTiyin: (revenue - refundTotal).toString(),
      transactionCount: Number(transactionCount), refundCount: Number(refundCount),
      averageReceiptTiyin: transactionCount ? ((revenue + transactionCount / 2n) / transactionCount).toString() : '0',
      paymentMethods,
      products: products.map((row) => ({
        productId: row.productId, name: row.name, unitsSold: Number(row.units),
        transactionCount: Number(row.transactions), revenueTiyin: row.gross,
      })),
    };
  }, { isolationLevel: 'RepeatableRead', timeout: 8_000 });
}
