import { z } from 'zod';
import { uuid } from '@tapora/shared/validation';
import type { PaymentMethod, Prisma, PrismaClient } from '../generated/prisma/client.js';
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

export async function analytics(db: PrismaClient, merchantId: string, filter: AnalyticsInput) {
  return db.$transaction(async (tx) => {
    if (filter.storeId && !await tx.store.findFirst({ where: { id: filter.storeId, merchantId }, select: { id: true } })) missing();
    const range = await localRange(tx, filter.period, filter.date);
    const occurredAt = { gte: range.start, lt: range.end };
    const scope = {
      merchantId,
      ...(filter.storeId && { terminal: { storeId: filter.storeId } }),
      ...(filter.cashierId && { cashierId: filter.cashierId }),
    } satisfies Prisma.ReceiptWhereInput;
    const [methods, refunds, products] = await Promise.all([
      tx.receipt.groupBy({
        by: ['paymentMethod'], where: { ...scope, occurredAt }, _sum: { totalTiyin: true }, _count: { _all: true },
      }),
      tx.$queryRaw<Array<{ paymentMethod: PaymentMethod; amount: bigint; count: bigint }>>`
        SELECT r."paymentMethod", SUM(f."amountTiyin")::bigint AS amount, COUNT(*) AS count
        FROM "tapora"."Refund" f
        JOIN "tapora"."Receipt" r ON r.id = f."receiptId" AND r."merchantId" = f."merchantId"
        JOIN "tapora"."Terminal" t ON t.id = r."terminalId"
        WHERE f."merchantId" = ${merchantId}::uuid AND f."occurredAt" >= ${range.start} AND f."occurredAt" < ${range.end}
          AND (${filter.storeId ?? null}::uuid IS NULL OR t."storeId" = ${filter.storeId ?? null}::uuid)
          AND (${filter.cashierId ?? null}::uuid IS NULL OR r."cashierId" = ${filter.cashierId ?? null}::uuid)
        GROUP BY r."paymentMethod"
      `,
      tx.$queryRaw<Array<{ productId: string | null; name: string; units: bigint; gross: bigint; transactions: bigint }>>`
        SELECT i."productId", COALESCE(p.name, i.name) AS name,
               SUM(i.quantity) AS units, SUM(i."lineTotalTiyin")::bigint AS gross, COUNT(DISTINCT r.id) AS transactions
        FROM "tapora"."Receipt" r
        JOIN "tapora"."ReceiptItem" i ON i."receiptId" = r.id AND i."merchantId" = r."merchantId"
        JOIN "tapora"."Terminal" t ON t.id = r."terminalId"
        LEFT JOIN "tapora"."Product" p ON p.id = i."productId" AND p."merchantId" = i."merchantId"
        WHERE r."merchantId" = ${merchantId}::uuid AND r."occurredAt" >= ${range.start} AND r."occurredAt" < ${range.end}
          AND (${filter.storeId ?? null}::uuid IS NULL OR t."storeId" = ${filter.storeId ?? null}::uuid)
          AND (${filter.cashierId ?? null}::uuid IS NULL OR r."cashierId" = ${filter.cashierId ?? null}::uuid)
        GROUP BY i."productId", COALESCE(p.name, i.name)
        ORDER BY gross DESC, name, i."productId" LIMIT 100
      `,
    ]);

    let revenue = 0n;
    let refundTotal = 0n;
    let transactionCount = 0;
    let refundCount = 0;
    const paymentMethods = [...new Set([...methods.map((row) => row.paymentMethod), ...refunds.map((row) => row.paymentMethod)])]
      .sort().map((method) => {
        const sales = methods.find((row) => row.paymentMethod === method);
        const returned = refunds.find((row) => row.paymentMethod === method);
        const gross = sales?._sum.totalTiyin ?? 0n;
        const refunded = returned?.amount ?? 0n;
        const count = sales?._count._all ?? 0;
        revenue += gross;
        refundTotal += refunded;
        transactionCount += count;
        refundCount += Number(returned?.count ?? 0n);
        return {
          paymentMethod: method, transactionCount: count, refundCount: Number(returned?.count ?? 0n),
          revenueTiyin: gross.toString(), refundTiyin: refunded.toString(), netSalesTiyin: (gross - refunded).toString(),
        };
      });
    return {
      period: filter.period, timezone: zone, startDate: range.startDay, endDateExclusive: range.endDay,
      currency: 'UZS' as const,
      revenueTiyin: revenue.toString(), refundTiyin: refundTotal.toString(),
      netSalesTiyin: (revenue - refundTotal).toString(),
      transactionCount, refundCount,
      averageReceiptTiyin: transactionCount ? ((revenue + BigInt(transactionCount) / 2n) / BigInt(transactionCount)).toString() : '0',
      paymentMethods,
      products: products.map((row) => ({
        productId: row.productId, name: row.name, unitsSold: Number(row.units),
        transactionCount: Number(row.transactions), revenueTiyin: row.gross.toString(),
      })),
    };
  }, { isolationLevel: 'RepeatableRead' });
}
