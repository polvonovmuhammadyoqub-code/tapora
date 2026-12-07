import { Router, json } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { telegramLocales, type TelegramLocale } from '@tapora/shared';
import { uuid } from '@tapora/shared/validation';
import { listOwnedReceipts, ownedReceiptDetails, ownedSpending } from '../advanced/customer-receipts.js';
import { dayAsDate, utcDay } from '../advanced/common.js';
import { receiptPdf } from '../advanced/documents.js';
import type { Config } from '../config.js';
import type { PrismaClient, TelegramCustomer } from '../generated/prisma/client.js';
import { ApiError } from '../security.js';
import type { createTelegramAuth } from './auth.js';
import { equalSecret, isTelegramRestricted } from './identity.js';
import type { ReceiptLinks } from './links.js';
import { botCopy, cash, saleDate, tashkentDay } from './locale.js';
import { assignedChat } from './notices.js';
import type { Keyboard, TelegramBot } from './transport.js';

const telegramId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const sender = z.object({ id: telegramId, is_bot: z.boolean() });
const chat = z.object({ id: z.number().int().safe(), type: z.string() });
const updateInput = z.object({
  update_id: z.number().int().nonnegative().safe(),
  message: z.object({
    from: sender.optional(), chat, date: z.number().int().nonnegative(), text: z.string().max(4_096).optional(),
  }).optional(),
  callback_query: z.object({
    id: z.string().min(1).max(128), from: sender, message: z.object({ chat }).optional(),
    data: z.string().min(1).max(64).optional(),
  }).optional(),
});

type Update = z.infer<typeof updateInput>;
const menuCommands = ['receipts', 'cashback', 'spending', 'warranties', 'app', 'news', 'settings', 'help'];

function messageAction(update: Update, username: string) {
  const callback = update.callback_query;
  if (callback?.message?.chat.type === 'private' && !callback.from.is_bot &&
      callback.message.chat.id === callback.from.id && callback.data) {
    return { chatId: String(callback.from.id), action: callback.data, callbackId: callback.id };
  }
  const message = update.message;
  if (!message?.text || !message.from || message.from.is_bot || message.chat.type !== 'private' ||
      message.chat.id !== message.from.id || Math.abs(Date.now() - message.date * 1_000) > 5 * 60_000) return null;
  const text = message.text.trim();
  const command = /^\/([a-z]+)(?:@([a-z\d_]+))?(?:\s+(.*))?$/is.exec(text);
  if (command?.[2] && command[2].toLowerCase() !== username.toLowerCase()) return null;
  const action = command?.[1]?.toLowerCase() ?? text;
  return { chatId: String(message.from.id), action, argument: command?.[3], callbackId: undefined };
}

function menuFor(locale: TelegramLocale) {
  const menu = botCopy[locale].menu;
  return [menu.slice(0, 2), menu.slice(2, 4), menu.slice(4, 6), menu.slice(6)];
}

export function telegramWebhook(
  db: PrismaClient, config: NonNullable<Config['telegram']>, origin: string, bot: TelegramBot, links: ReceiptLinks,
  auth: ReturnType<typeof createTelegramAuth>,
) {
  const routes = Router();
  const commandLimit = rateLimit({
    windowMs: 60_000, limit: 30, standardHeaders: false, legacyHeaders: false,
    keyGenerator: (_req, res) => res.locals.incoming.action.chatId as string,
    skip: (_req, res) => Boolean(res.locals.incoming.start),
    handler: (_req, res) => { res.sendStatus(204); },
  });

  async function handle(chatId: string, account: TelegramCustomer | null, action: string, argument?: string) {
    const locale = account?.locale ?? 'uz';
    const copy = botCopy[locale];
    const command = menuCommands[copy.menu.findIndex((label) => label === action)] ?? action;

    if (command === 'start' || command === 'menu') {
      await bot.message(chatId, copy.welcome, undefined, menuFor(locale));
      return;
    }
    if (command === 'app') {
      await bot.message(chatId, 'Tapora', [[{ text: copy.tapora, url: origin }]]);
      return;
    }
    if (command === 'help') {
      await bot.message(chatId, copy.help);
      return;
    }

    const userId = account?.userId;
    if (!account || !userId || await isTelegramRestricted(db, userId)) {
      await bot.message(chatId, copy.connect, [[{ text: copy.tapora, url: origin }]]);
      return;
    }
    async function send(text: string, buttons?: Keyboard) {
      if (account && userId && await assignedChat(db, account, userId) === chatId) {
        await bot.message(chatId, text, buttons);
      }
    }

    const detail = /^([rp]):([a-f0-9-]{36})$/i.exec(command);
    const receiptId = uuid.safeParse(detail?.[2]);
    if (detail && receiptId.success) {
      const receipt = await ownedReceiptDetails(db, userId, receiptId.data).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      });
      if (!receipt) {
        await send(copy.missing);
        return;
      }
      if (detail[1] === 'p') {
        const pdf = await receiptPdf(receipt);
        if (await assignedChat(db, account, userId) === chatId) {
          await bot.document(chatId, `tapora-receipt-${receipt.id}.pdf`, pdf);
        }
        return;
      }

      const warranties = await db.warranty.findMany({
        where: { ownerId: userId, receiptId: receipt.id }, orderBy: { expiresOn: 'asc' },
        select: { expiresOn: true, item: { select: { name: true } } }, take: 5,
      });
      const products = receipt.items.slice(0, 12).map((item) => `• ${item.name.slice(0, 95)} × ${item.quantity}`);
      const text = [
        receipt.merchantName, `${copy.store}: ${receipt.storeName}`, `${copy.date}: ${saleDate(receipt.occurredAt, locale)}`,
        `${copy.total}: ${cash(receipt.totalTiyin, locale)}`,
        `${copy.refund}: ${cash(receipt.refundTiyin, locale)}`,
        copy.nonFiscal, ...products,
        ...(receipt.items.length > products.length ? [copy.moreItems(receipt.items.length - products.length)] : []),
        ...warranties.map((entry) => `${copy.warranty} · ${entry.item.name.slice(0, 45)} · ${utcDay(entry.expiresOn)}`),
      ].join('\n');
      await send(text, [[
        { text: copy.pdf, callback_data: `p:${receipt.id}` },
        { text: copy.tapora, url: links.create({ receiptId: receipt.id, ownerId: userId, customerId: account.id }) },
      ]]);
      return;
    }

    if (command === 'receipts' || command === 'search' || /^h:[1-9]\d?$/.test(command)) {
      const match = /^(?:(\d{1,2})\s+)?(.*)$/s.exec(argument ?? '');
      const query = command === 'search' ? match?.[2]?.trim().slice(0, 100) : undefined;
      if (command === 'search' && !query) {
        await send(copy.searchHint);
        return;
      }
      const page = Math.max(1, Math.min(99, Number(match?.[1] ?? (command.startsWith('h:') ? command.slice(2) : 1))));
      const result = await listOwnedReceipts(db, userId, { q: query, limit: 6, page });
      const buttons: Keyboard = result.items.map((receipt) => [{
        text: `${receipt.storeName.slice(0, 24)} · ${cash(receipt.totalTiyin, locale)}`,
        callback_data: `r:${receipt.id}`,
      }]);
      if (!query) {
        const paging = [
          ...(page > 1 ? [{ text: copy.previous, callback_data: `h:${page - 1}` }] : []),
          ...(page < 99 && result.hasMore ? [{ text: copy.next, callback_data: `h:${page + 1}` }] : []),
        ];
        if (paging.length) buttons.push(paging);
      }
      const description = result.items.length
        ? result.items.map((receipt) => `${receipt.storeName} · ${saleDate(receipt.occurredAt, locale)} · ${cash(receipt.totalTiyin, locale)}`)
        : [copy.empty];
      await send([...description, query && result.hasMore && page < 99 ? copy.searchPage(page + 1, query) : copy.searchHint].join('\n'), buttons);
      return;
    }

    if (command === 'spending') {
      const today = tashkentDay();
      const to = utcDay(new Date(dayAsDate(today).getTime() + 86_400_000));
      const report = await ownedSpending(db, userId, { from: `${today.slice(0, 7)}-01`, to });
      await send([
        copy.spendingIntro, `${copy.gross}: ${cash(report.grossTiyin, locale)}`,
        `${copy.refund}: ${cash(report.refundTiyin, locale)}`, `${copy.net}: ${cash(report.netTiyin, locale)}`,
        ...report.categories.slice(0, 12).map((category) => `${category.name ?? copy.noCategory}: ${cash(category.netTiyin, locale)}`),
      ].join('\n'));
      return;
    }

    if (command === 'warranties') {
      const rows = await db.warranty.findMany({
        where: { ownerId: userId, expiresOn: { gte: dayAsDate(tashkentDay()) } },
        orderBy: [{ expiresOn: 'asc' }, { id: 'asc' }], take: 10,
        select: { expiresOn: true, receiptId: true, item: { select: { name: true } } },
      });
      await send(rows.map((row) => `${row.item.name} · ${utcDay(row.expiresOn)}`).join('\n') || copy.empty,
        rows.map((row) => [{ text: row.item.name.slice(0, 45), callback_data: `r:${row.receiptId}` }]));
      return;
    }

    if (command === 'cashback') {
      const rows = await db.cashbackSettlement.findMany({
        where: { ownerId: userId, settledAt: { lte: new Date() } }, orderBy: [{ settledAt: 'desc' }, { id: 'desc' }],
        take: 10, select: { receiptId: true, amountTiyin: true, settledAt: true },
      });
      await send([copy.cashbackHint, ...rows.map((row) => `${saleDate(row.settledAt, locale)} · ${cash(row.amountTiyin, locale)}`),
        ...(!rows.length ? [copy.empty] : [])].join('\n'));
      return;
    }

    if (command === 'news') {
      const rows = account.updateNotices ? await db.telegramNotice.findMany({
        where: { customerId: account.id, userId, kind: 'UPDATE', state: 'SENT', campaignId: { not: null } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 2,
        select: { campaign: { select: { textUz: true, textRu: true, textEn: true } } },
      }) : [];
      const messages = rows.flatMap(({ campaign }) => campaign ?
        [(locale === 'ru' ? campaign.textRu : locale === 'en' ? campaign.textEn : campaign.textUz) ?? campaign.textUz] : []);
      await send(messages.join('\n\n') || copy.empty);
      return;
    }

    if (command === 'settings') {
      await send(copy.settings, [
        telegramLocales.map((lang) => ({ text: { uz: 'Oʻzbekcha', ru: 'Русский', en: 'English' }[lang], callback_data: `lang:${lang}` })),
        [{ text: copy.tapora, url: `${origin}/#profile` }],
        [{ text: '/unsubscribe', callback_data: 'unsubscribe' }],
      ]);
      return;
    }
    const where = { id: account.id, userId, revokedAt: null };
    if (command === 'unsubscribe') {
      await db.telegramCustomer.updateMany({ where, data: { updateNotices: false, promotionNotices: false, testNotices: false } });
      await send(copy.unsubscribed);
      return;
    }
    const lang = z.enum(telegramLocales).safeParse(command.startsWith('lang:') ? command.slice(5) : undefined);
    if (lang.success) {
      await db.telegramCustomer.updateMany({ where, data: { locale: lang.data } });
      if (await assignedChat(db, account, userId) === chatId) {
        await bot.message(chatId, botCopy[lang.data].preferenceSaved, undefined, menuFor(lang.data));
      }
      return;
    }
    await send(copy.help);
  }

  routes.post('/', (req, _res, next) => {
    const header = req.get('X-Telegram-Bot-Api-Secret-Token');
    if (!header || header.length > 256 || !equalSecret(header, config.webhookSecret)) {
      throw new ApiError(401, 'INVALID_WEBHOOK', 'Invalid webhook credentials.');
    }
    next();
  }, json({ limit: '64kb' }), (req, res, next) => {
    const update = updateInput.safeParse(req.body);
    if (!update.success) {
      res.sendStatus(204);
      return;
    }
    const action = messageAction(update.data, config.username);
    if (!action) {
      res.sendStatus(204);
      return;
    }
    const start = action.action === 'start' && action.argument?.startsWith('auth_') ? action.argument.slice(5) : undefined;
    res.locals.incoming = { id: update.data.update_id, action, start };
    next();
  }, commandLimit, async (_req, res) => {
    const { id, action, start } = res.locals.incoming as {
      id: number; action: NonNullable<ReturnType<typeof messageAction>>; start?: string;
    };
    const accepted = await db.$transaction(async (tx) => {
      const reserved = await tx.telegramUpdate.createMany({
        data: [{ id: BigInt(id) }], skipDuplicates: true,
      });
      if (!reserved.count) return null;
      return { otp: start ? await auth.acceptStart(tx, start, action.chatId) : null };
    });
    if (accepted) {
      const account = await db.telegramCustomer.findUnique({ where: { telegramId: action.chatId } });
      if (action.callbackId) await bot.answer(action.callbackId);
      if (accepted.otp) await bot.message(accepted.otp.chat, accepted.otp.text);
      else if (start) await bot.message(action.chatId, botCopy[account?.locale ?? 'uz'].noCode);
      else await handle(action.chatId, account, action.action, action.argument);
    }
    res.sendStatus(204);
  });

  return routes;
}

export const preferencesInput = z.strictObject({
  receiptNotices: z.boolean(), refundNotices: z.boolean(), warrantyNotices: z.boolean(),
  cashbackNotices: z.boolean(), updateNotices: z.boolean(), promotionNotices: z.boolean(), testNotices: z.boolean(),
  locale: z.enum(telegramLocales),
});
