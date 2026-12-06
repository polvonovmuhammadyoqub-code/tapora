import { Router, type RequestHandler } from 'express';
import { telegramLocales, telegramNoticeStates, type TelegramPreferences } from '@tapora/shared';
import { uuid } from '@tapora/shared/validation';
import { z } from 'zod';
import { actorFrom, conflict, missing, param, requireAdmin, write } from '../advanced/common.js';
import type { Prisma, PrismaClient, TelegramCampaign } from '../generated/prisma/client.js';
import { ApiError } from '../security.js';
import { preferencesInput } from './bot.js';
import { canRecoverWithPassword, isPrivileged } from './identity.js';
import type { ReceiptLinks } from './links.js';
import { preferenceFor } from './notices.js';

const preferences = {
  locale: true, receiptNotices: true, refundNotices: true, warrantyNotices: true,
  cashbackNotices: true, updateNotices: true, promotionNotices: true, testNotices: true,
} as const;

export function telegramAccountRoutes(db: PrismaClient, mutate: RequestHandler, links: ReceiptLinks) {
  const routes = Router();

  routes.get('/', async (_req, res) => {
    const actor = actorFrom(res);
    const account = await db.telegramCustomer.findUnique({
      where: { userId: actor.id }, select: { ...preferences, connectedAt: true },
    });
    const eligible = !await isPrivileged(db, actor.id);
    const recovery = canRecoverWithPassword(actor);
    const { connectedAt, ...prefs } = account ?? {};
    res.json({
      connected: Boolean(account), canLink: eligible && !account && Boolean(recovery),
      canDisconnect: Boolean(account && recovery),
      connectedAt: connectedAt?.toISOString() ?? null, preferences: account ? prefs : null,
    });
  });

  routes.put('/preferences', mutate, async (req, res) => {
    const data: TelegramPreferences = preferencesInput.parse(req.body);
    if (!(await db.telegramCustomer.updateMany({ where: { userId: actorFrom(res).id }, data })).count) missing();
    res.json(data);
  });

  routes.delete('/', mutate, async (_req, res) => {
    const actor = actorFrom(res);
    if (!canRecoverWithPassword(actor)) {
      throw new ApiError(403, 'RECENT_PASSWORD_REQUIRED', 'Sign in again with your verified email and password to disconnect Telegram.');
    }
    await db.$transaction(async (tx) => {
      const account = await tx.telegramCustomer.findUnique({ where: { userId: actor.id }, select: { id: true } });
      if (!account) return;
      const now = new Date();
      const changed = await tx.telegramCustomer.updateMany({
        where: { id: account.id, userId: actor.id, revokedAt: null },
        data: { telegramId: null, userId: null, linkUserId: null, linkUntil: null, revokedAt: now, revokedUserId: actor.id },
      });
      if (changed.count) {
        await tx.telegramNotice.updateMany({
          where: { customerId: account.id, state: 'PENDING' },
          data: { state: 'CANCELLED', completedAt: now, failure: 'INELIGIBLE' },
        });
        await tx.advancedEvent.create({ data: { action: 'TELEGRAM_DISCONNECTED', actorId: actor.id, resourceId: account.id } });
      }
    });
    res.sendStatus(204);
  });

  routes.post('/receipt-links', mutate, async (req, res) => {
    const { token } = z.strictObject({ token: z.string().max(350) }).parse(req.body);
    const target = links.read(token);
    const userId = actorFrom(res).id;
    if (!target || target.ownerId !== userId) missing();
    const [connection, receipt] = await Promise.all([
      db.telegramCustomer.findFirst({ where: { id: target.customerId, userId, revokedAt: null }, select: { id: true } }),
      db.receipt.findFirst({ where: { id: target.receiptId, claimedById: userId }, select: { id: true } }),
    ]);
    if (!connection || !receipt) missing();
    res.json({ receiptId: receipt.id });
  });

  return routes;
}

const text = z.string().trim().min(1).max(1500);
const campaignInput = z.strictObject({
  kind: z.enum(['UPDATE', 'PROMOTION', 'TEST']),
  audience: z.enum(telegramLocales).nullable(),
  targetId: uuid.nullable(),
  textUz: text, textRu: text.nullable(), textEn: text.nullable(),
}).refine((value) => value.kind === 'TEST' ? value.targetId && value.audience === null : value.targetId === null, {
  path: ['targetId'], message: 'A test requires a single opted-in recipient.',
});
type CampaignInput = z.infer<typeof campaignInput>;
const maxBroadcast = 5_000;

function eligibleAudience(input: Pick<CampaignInput, 'kind' | 'audience' | 'targetId'>): Prisma.TelegramCustomerWhereInput {
  const preference = preferenceFor[input.kind];
  return {
    telegramId: { not: null }, revokedAt: null,
    user: { is: { isAdmin: false, suspendedAt: null, memberships: { none: {} }, ...(input.targetId && { id: input.targetId }) } },
    ...(input.audience && { locale: input.audience }),
    ...(preference && { [preference]: true }),
  };
}

const campaignActions = ['TELEGRAM_CAMPAIGN_QUEUED', 'TELEGRAM_CAMPAIGN_RETRIED'];

async function withCounts(db: PrismaClient, campaigns: TelegramCampaign[]) {
  if (!campaigns.length) return [];
  const grouped = await db.telegramNotice.groupBy({
    by: ['campaignId', 'state'], where: { campaignId: { in: campaigns.map((item) => item.id) } }, _count: { _all: true },
  });
  return campaigns.map((campaign) => {
    const counts = Object.fromEntries(telegramNoticeStates.map((state) => [state, 0]));
    for (const row of grouped) if (row.campaignId === campaign.id) counts[row.state] = row._count._all;
    return { ...campaign, counts };
  });
}

export function telegramAdminRoutes(db: PrismaClient, mutate: RequestHandler) {
  const routes = Router();
  routes.use(async (_req, res, next) => {
    await requireAdmin(db, actorFrom(res).id);
    next();
  });

  routes.post('/campaigns/preview', mutate, async (req, res) => {
    const input = campaignInput.parse(req.body);
    const eligible = await db.telegramCustomer.count({ where: eligibleAudience(input) });
    res.json({ eligible, textUz: input.textUz, textRu: input.textRu ?? input.textUz, textEn: input.textEn ?? input.textUz });
  });

  routes.post('/campaigns', mutate, async (req, res) => {
    const input = campaignInput.parse(req.body);
    await write(db, req, res, 'TELEGRAM_CAMPAIGN_QUEUED', input, async (tx, actor) => {
      const audience = await tx.telegramCustomer.findMany({
        where: eligibleAudience(input), select: { id: true, userId: true }, orderBy: { id: 'asc' }, take: maxBroadcast + 1,
      });
      if (!audience.length) conflict('No eligible Telegram recipients.');
      if (audience.length > maxBroadcast) conflict('Choose a smaller audience for this broadcast.');
      const campaign = await tx.telegramCampaign.create({ data: { ...input, actorId: actor.id } });
      await tx.telegramNotice.createMany({
        data: audience.flatMap(({ id, userId }) => userId ? [{
          eventKey: `CAMPAIGN:${campaign.id}:${id}`, customerId: id, userId, campaignId: campaign.id, kind: input.kind,
        }] : []),
      });
      return campaign.id;
    }, { admin: true }, true);
  });

  routes.get('/campaigns', async (_req, res) => {
    const campaigns = await db.telegramCampaign.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 30 });
    res.json(await withCounts(db, campaigns));
  });

  routes.get('/campaigns/:id', async (req, res) => {
    const id = param(req, 'id');
    const campaign = await db.telegramCampaign.findUnique({ where: { id } });
    if (!campaign) missing();
    const [items, audit] = await Promise.all([
      withCounts(db, [campaign]),
      db.advancedEvent.findMany({
        where: { resourceId: id, action: { in: campaignActions } },
        orderBy: { createdAt: 'desc' }, take: 30,
        select: { id: true, actorId: true, action: true, createdAt: true },
      }),
    ]);
    res.json({ ...items[0], audit });
  });

  routes.post('/campaigns/:id/retry', mutate, async (req, res) => {
    const id = param(req, 'id');
    await write(db, req, res, 'TELEGRAM_CAMPAIGN_RETRIED', null, async (tx) => {
      if (!await tx.telegramCampaign.findUnique({ where: { id }, select: { id: true } })) missing();
      const retried = await tx.telegramNotice.updateMany({
        where: { campaignId: id, state: 'FAILED' },
        data: { state: 'PENDING', attempts: 0, nextAttemptAt: new Date(), completedAt: null, failure: null },
      });
      if (!retried.count) conflict('There are no confirmed failures to retry.');
      return id;
    }, { admin: true });
  });

  return routes;
}
