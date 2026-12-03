import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { uuid } from '@tapora/shared/validation';
import type { PrismaClient } from '../generated/prisma/client.js';
import { analytics, analyticsInput } from './analytics.js';
import { actorFrom, conflict, dayAsDate, merchantFrom, paged, pagination, windowFor, write } from './common.js';
import { requireRole } from '../security.js';

const telegramReportInput = analyticsInput.pick({ period: true, date: true });
const bindingSchema = z.record(uuid, z.string().regex(/^-?[1-9]\d{0,18}$/));

export function telegramConfig(env: NodeJS.ProcessEnv) {
  const token = env.TAPORA_TELEGRAM_BOT_TOKEN;
  const raw = env.TAPORA_TELEGRAM_CHAT_BINDINGS;
  if (!token || !raw) return null;
  try {
    const bindings = bindingSchema.parse(JSON.parse(raw));
    if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token) || !Object.keys(bindings).length) throw new Error();
    return { token, bindings };
  } catch {
    throw new Error('Check the Telegram token and chat binding configuration.');
  }
}

export function telegramRoutes(db: PrismaClient, mutationLimit: RequestHandler) {
  const routes = Router({ mergeParams: true });

  routes.get('/settings', async (req, res) => {
    const merchantId = merchantFrom(req);
    const row = await db.telegramSetting.findUnique({ where: { merchantId } });
    res.json({ enabled: row?.enabled ?? false, configured: Boolean(telegramConfig(process.env)?.bindings[merchantId]) });
  });

  routes.put('/settings', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    const input = z.strictObject({ enabled: z.boolean() }).parse(req.body);
    await write(db, req, res, 'TELEGRAM_CONFIGURED', input, async (tx) => {
      await tx.telegramSetting.upsert({ where: { merchantId }, create: { merchantId, ...input }, update: input });
      if (!input.enabled) await tx.telegramDelivery.updateMany({
        where: { merchantId, state: 'PENDING' }, data: { state: 'CANCELLED', completedAt: new Date() },
      });
      return merchantId;
    }, { merchantId, roles: ['OWNER'] });
  });

  routes.get('/deliveries', async (req, res) => {
    const paging = pagination.parse(req.query);
    const rows = await db.telegramDelivery.findMany({
      where: { merchantId: merchantFrom(req) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...windowFor(paging),
      select: { id: true, period: true, periodStart: true, state: true, createdAt: true, attemptedAt: true, completedAt: true },
    });
    res.json(paged(rows, paging));
  });

  routes.post('/deliveries', mutationLimit, async (req, res) => {
    const merchantId = merchantFrom(req);
    await requireRole(db, actorFrom(res).id, merchantId, ['OWNER']);
    const input = telegramReportInput.parse(req.body);
    const report = await analytics(db, merchantId, input);
    const summary = [
      'TAPORA • Non-fiscal sales summary',
      `${report.startDate} to ${report.endDateExclusive} (exclusive), Asia/Tashkent`,
      `Transactions: ${report.transactionCount}`,
      `Gross: ${report.revenueTiyin} tiyin (UZS)`,
      `Refunds: ${report.refundTiyin} tiyin (UZS)`,
      `Net: ${report.netSalesTiyin} tiyin (UZS)`,
    ].join('\n');
    await write(db, req, res, 'TELEGRAM_REPORT_QUEUED', input, async (tx, actor) => {
      const [setting] = await tx.$queryRaw<Array<{ enabled: boolean }>>`
        SELECT enabled FROM "tapora"."TelegramSetting" WHERE "merchantId" = ${merchantId}::uuid FOR UPDATE
      `;
      if (!setting?.enabled) conflict('The merchant has disabled Telegram reporting.');
      const row = await tx.telegramDelivery.create({
        data: { merchantId, actorId: actor.id, period: input.period, periodStart: dayAsDate(report.startDate), summary },
      });
      return row.id;
    }, { merchantId, roles: ['OWNER'] }, true);
  });

  return routes;
}

export type TelegramTransport = (chatId: string, summary: string) => Promise<'SENT' | 'FAILED' | 'UNKNOWN'>;

export function telegramTransport(token: string): TelegramTransport {
  return async (chatId, text) => {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, link_preview_options: { is_disabled: true } }),
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    if (response.status >= 500) return 'UNKNOWN';
    if (!response.ok) return 'FAILED';
    const message = z.object({ ok: z.boolean() }).parse(await response.json());
    return message.ok ? 'SENT' : 'FAILED';
  };
}

// A lost process cannot prove whether Telegram received a claimed message.
export async function reconcileTelegram(db: PrismaClient, now = new Date()) {
  const cutoff = new Date(now.getTime() - 10 * 60_000);
  return db.$transaction(async (tx) => {
    const jobs = await tx.$queryRaw<Array<{ id: string; merchantId: string; actorId: string }>>`
      WITH stale AS (
        SELECT id FROM "tapora"."TelegramDelivery"
        WHERE state = 'SENDING' AND "attemptedAt" < ${cutoff}
        ORDER BY "attemptedAt", id LIMIT 100 FOR UPDATE SKIP LOCKED
      )
      UPDATE "tapora"."TelegramDelivery" d SET state = 'UNKNOWN', "completedAt" = ${now}
      FROM stale WHERE d.id = stale.id RETURNING d.id, d."merchantId", d."actorId"
    `;
    if (jobs.length > 0) await tx.advancedEvent.createMany({
      data: jobs.map(({ id, ...job }) => ({ ...job, action: 'TELEGRAM_UNKNOWN', resourceId: id })),
    });
    return jobs.length;
  });
}

export async function dispatchTelegram(db: PrismaClient, bindings: Record<string, string>, send: TelegramTransport) {
  const merchants = Object.keys(bindings);
  if (!merchants.length) return null;
  const job = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT d.id FROM "tapora"."TelegramDelivery" d
      JOIN "tapora"."TelegramSetting" s ON d."merchantId" = s."merchantId"
      JOIN "tapora"."StaffMembership" m ON m."merchantId" = d."merchantId" AND m."userId" = d."actorId"
      WHERE d.state = 'PENDING' AND s.enabled AND m.role = 'OWNER' AND d."merchantId" = ANY(${merchants}::uuid[])
      ORDER BY d."createdAt", d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED
    `;
    const [candidate] = rows;
    if (!candidate) return null;
    return tx.telegramDelivery.update({
      where: { id: candidate.id }, data: { state: 'SENDING', attemptedAt: new Date() },
    });
  });
  if (!job) return null;
  const chatId = bindings[job.merchantId];
  let state: Awaited<ReturnType<TelegramTransport>> = 'UNKNOWN';
  if (chatId) {
    try { state = await send(chatId, job.summary); } catch { /* An interrupted response cannot prove non-delivery. */ }
  }
  await db.$transaction(async (tx) => {
    const completed = await tx.telegramDelivery.updateMany({
      where: { id: job.id, state: 'SENDING' }, data: { state, completedAt: new Date() },
    });
    if (completed.count) await tx.advancedEvent.create({
      data: { merchantId: job.merchantId, actorId: job.actorId, action: `TELEGRAM_${state}`, resourceId: job.id },
    });
  });
  return state;
}
