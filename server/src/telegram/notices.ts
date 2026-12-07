import { randomInt } from 'node:crypto';
import type { TelegramPreferenceKey } from '@tapora/shared';
import { dayAsDate, utcDay, type Db } from '../advanced/common.js';
import type { PrismaClient, TelegramCustomer, TelegramNotice, TelegramNoticeKind } from '../generated/prisma/client.js';
import { isTelegramRestricted } from './identity.js';
import type { ReceiptLinks } from './links.js';
import { botCopy, cash, tashkentDay } from './locale.js';
import type { Keyboard, TelegramBot, TelegramResult } from './transport.js';

export const preferenceFor: Record<TelegramNoticeKind, TelegramPreferenceKey | null> = {
  RECEIPT: 'receiptNotices', REFUND: 'refundNotices', WARRANTY: 'warrantyNotices', CASHBACK: 'cashbackNotices',
  SECURITY: null, UPDATE: 'updateNotices', PROMOTION: 'promotionNotices', TEST: 'testNotices',
};

type EventKind = 'RECEIPT' | 'REFUND' | 'SECURITY';
export async function queueCustomerNotice(tx: Db, userId: string, kind: EventKind, resourceId: string) {
  const account = await tx.telegramCustomer.findUnique({ where: { userId } });
  const preference = preferenceFor[kind];
  if (!account?.telegramId || (preference && !account[preference])) return;
  await tx.telegramNotice.createMany({
    data: [{ eventKey: `${kind}:${resourceId}`, customerId: account.id, userId, kind, resourceId }],
    skipDuplicates: true,
  });
}

const maxAttempts = 5;

async function claimJob(db: PrismaClient, now: Date) {
  return db.$transaction(async (tx) => {
    const [job] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "tapora"."TelegramNotice"
      WHERE state = 'PENDING' AND "nextAttemptAt" <= ${now}
      ORDER BY "nextAttemptAt", id LIMIT 1 FOR UPDATE SKIP LOCKED
    `;
    return job ? tx.telegramNotice.update({
      where: { id: job.id },
      data: { state: 'SENDING', attemptedAt: now, attempts: { increment: 1 } },
      include: { customer: true, campaign: true },
    }) : null;
  });
}

async function noticeText(db: PrismaClient, job: NonNullable<Awaited<ReturnType<typeof claimJob>>>) {
  const copy = botCopy[job.customer.locale];
  if (job.campaign) {
    const { textUz, textRu, textEn } = job.campaign;
    return { text: (job.customer.locale === 'ru' ? textRu : job.customer.locale === 'en' ? textEn : textUz) ?? textUz };
  }
  if (job.kind === 'SECURITY') return { text: copy.securityEvent };
  if (!job.resourceId) return null;

  switch (job.kind) {
    case 'RECEIPT': {
      const receipt = await db.receipt.findFirst({
        where: { id: job.resourceId, claimedById: job.userId }, select: { id: true },
      });
      return receipt && { text: copy.receiptEvent, receiptId: receipt.id };
    }
    case 'REFUND': {
      const refund = await db.refund.findFirst({
        where: { id: job.resourceId, receipt: { claimedById: job.userId } }, select: { receiptId: true },
      });
      return refund && { text: copy.refundEvent, receiptId: refund.receiptId };
    }
    case 'WARRANTY': {
      const warranty = await db.warranty.findFirst({
        where: { id: job.resourceId, ownerId: job.userId }, select: { receiptId: true, expiresOn: true },
      });
      if (!warranty || job.eventKey !== warrantyKey(job.resourceId, warranty.expiresOn) ||
          utcDay(warranty.expiresOn) < tashkentDay()) return null;
      return { text: `${copy.warrantyEvent} ${utcDay(warranty.expiresOn)}`, receiptId: warranty.receiptId };
    }
    case 'CASHBACK': {
      const cashback = await db.cashbackSettlement.findFirst({
        where: { id: job.resourceId, ownerId: job.userId, settledAt: { lte: new Date() } },
        select: { receiptId: true, amountTiyin: true },
      });
      return cashback && {
        text: `${copy.cashbackEvent} ${cash(cashback.amountTiyin, job.customer.locale)}`, receiptId: cashback.receiptId,
      };
    }
    default:
      return null;
  }
}

export async function assignedChat(db: Db, account: TelegramCustomer, userId: string) {
  const active = await db.telegramCustomer.findFirst({
    where: { id: account.id, userId, revokedAt: null, user: { suspendedAt: null } }, select: { telegramId: true },
  });
  return active?.telegramId ?? null;
}

function nextState(result: TelegramResult, job: TelegramNotice, now: Date) {
  if (result.state === 'RETRY') {
    if (job.attempts >= maxAttempts) return { state: 'FAILED' as const, failure: 'RATE_LIMIT', completedAt: now };
    const backoff = 2 ** job.attempts * 5 + randomInt(0, 5);
    const nextAttemptAt = new Date(now.getTime() + Math.max(backoff, Math.min(result.afterSeconds, 86_400)) * 1_000);
    return { state: 'PENDING' as const, failure: 'RATE_LIMIT', nextAttemptAt };
  }
  return result.state === 'SENT'
    ? { state: result.state, completedAt: now, providerMessageId: result.messageId, failure: null }
    : { state: result.state, completedAt: now, failure: result.failure };
}

export async function dispatchNotice(db: PrismaClient, bot: TelegramBot, links: ReceiptLinks, now = new Date()) {
  const job = await claimJob(db, now);
  if (!job) return null;
  const preference = preferenceFor[job.kind];
  const payload = await noticeText(db, job);
  const current = await db.telegramCustomer.findFirst({ where: { id: job.customerId, userId: job.userId, revokedAt: null } });
  const eligible = current?.telegramId && (!preference || current[preference]) &&
    (!job.campaign?.audience || current.locale === job.campaign.audience) && !await isTelegramRestricted(db, job.userId);

  let data: ReturnType<typeof nextState> | { state: 'CANCELLED'; failure: string; completedAt: Date };
  if (current?.telegramId && eligible && payload) {
    const buttons: Keyboard | undefined = payload.receiptId ? [[{
      text: botCopy[current.locale].tapora,
      url: links.create({ receiptId: payload.receiptId, ownerId: job.userId, customerId: current.id }),
    }]] : undefined;
    let result: TelegramResult;
    try {
      result = await bot.message(current.telegramId, payload.text, buttons);
    } catch {
      result = { state: 'UNKNOWN', failure: 'UNCONFIRMED' };
    }
    data = nextState(result, job, new Date());
  } else {
    data = { state: 'CANCELLED', failure: 'INELIGIBLE', completedAt: new Date() };
  }
  await db.telegramNotice.updateMany({ where: { id: job.id, state: 'SENDING' }, data });
  return data.state;
}

const warrantyKey = (id: string, date: Date) => `WARRANTY:${id}:${utcDay(date)}`;

export async function queueScheduledNotices(db: PrismaClient, now = new Date()) {
  const start = dayAsDate(tashkentDay(now));
  const end = new Date(start.getTime() + 7 * 86_400_000);
  // Deduplication is part of the query so processed rows cannot starve later eligible rows.
  const warranties = await db.$queryRaw<Array<{ id: string; expiresOn: Date; customerId: string; userId: string }>>`
    SELECT w.id, w."expiresOn", c.id AS "customerId", c."userId"
    FROM "tapora"."Warranty" w
    JOIN "tapora"."TelegramCustomer" c ON c."userId" = w."ownerId"
    WHERE c."warrantyNotices" AND w."expiresOn" BETWEEN ${utcDay(start)}::date AND ${utcDay(end)}::date
      AND NOT EXISTS (SELECT 1 FROM "tapora"."TelegramNotice" n
        WHERE n."eventKey" = 'WARRANTY:' || w.id::text || ':' || to_char(w."expiresOn", 'YYYY-MM-DD'))
    ORDER BY w."expiresOn", w.id LIMIT 250
  `;
  const cashback = await db.$queryRaw<Array<{ id: string; customerId: string; userId: string }>>`
    SELECT s.id, c.id AS "customerId", c."userId"
    FROM "tapora"."CashbackSettlement" s
    JOIN "tapora"."TelegramCustomer" c ON c."userId" = s."ownerId"
    WHERE c."cashbackNotices" AND s."settledAt" BETWEEN c."connectedAt" AND ${now}
      AND NOT EXISTS (SELECT 1 FROM "tapora"."TelegramNotice" n WHERE n."eventKey" = 'CASHBACK:' || s.id::text)
    ORDER BY s."settledAt", s.id LIMIT 250
  `;
  await db.telegramNotice.createMany({
    data: [
      ...warranties.map(({ id, expiresOn, ...owner }) => ({
        ...owner, resourceId: id, kind: 'WARRANTY' as const, eventKey: warrantyKey(id, expiresOn),
      })),
      ...cashback.map(({ id, ...owner }) => ({
        ...owner, resourceId: id, kind: 'CASHBACK' as const, eventKey: `CASHBACK:${id}`,
      })),
    ],
    skipDuplicates: true,
  });
}

export async function reconcileNotices(db: PrismaClient, now = new Date()) {
  await db.telegramNotice.updateMany({
    where: { state: 'SENDING', attemptedAt: { lt: new Date(now.getTime() - 60_000) } },
    data: { state: 'UNKNOWN', completedAt: now, failure: 'UNCONFIRMED' },
  });
}

export async function pruneBotEvents(db: PrismaClient, now = new Date()) {
  const yesterday = new Date(now.getTime() - 86_400_000);
  await db.telegramAuthChallenge.deleteMany({ where: { expiresAt: { lt: yesterday } } });
  await db.telegramUpdate.deleteMany({ where: { receivedAt: { lt: new Date(now.getTime() - 7 * 86_400_000) } } });
}
