import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { uuid } from '@tapora/shared/validation';
import type { ReceiptDetail } from '@tapora/shared';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { ensureUser } from '../security.js';
import { actorFrom, dayAsDate, dateOnly, missing, ownReceipt, paged, pagination, param, utcDay, windowFor, write } from './common.js';

const details = z.string().trim().max(300).nullable();
const itemFields = z.strictObject({
  name: z.string().trim().min(1).max(160), quantity: z.number().int().min(1).max(10_000), checked: z.boolean(),
});

export function customerToolsRoutes(
  db: PrismaClient, ownerDetail: (ownerId: string, id: string, tx: Prisma.TransactionClient) => Promise<ReceiptDetail>, mutate: RequestHandler,
) {
  const routes = Router();

  routes.post('/profile', mutate, async (req, res) => {
    await write(db, req, res, 'PROFILE_REGISTERED', null, async (tx, actor) => {
      await ensureUser(tx, actor.id);
      return actor.id;
    });
  });

  routes.get('/warranties', async (req, res) => {
    const paging = pagination.parse(req.query);
    const rows = await db.warranty.findMany({
      where: { ownerId: actorFrom(res).id }, orderBy: [{ expiresOn: 'asc' }, { id: 'asc' }], ...windowFor(paging),
      select: { id: true, expiresOn: true, receiptId: true, position: true, details: true },
    });
    res.json(paged(rows.map((row) => ({ ...row, expiresOn: utcDay(row.expiresOn) })), paging));
  });

  routes.post('/warranties', mutate, async (req, res) => {
    const input = z.strictObject({
      receiptId: uuid, position: z.number().int().min(0).max(99), expiresOn: dateOnly, details: details.optional(),
    }).parse(req.body);
    await write(db, req, res, 'WARRANTY_CREATED', input, async (tx, actor) => {
      await ownReceipt(tx, actor.id, input.receiptId);
      const line = await tx.receiptItem.findUnique({
        where: { receiptId_position: { receiptId: input.receiptId, position: input.position } }, select: { position: true },
      });
      if (!line) missing();
      const row = await tx.warranty.create({
        data: { ...input, ownerId: actor.id, expiresOn: dayAsDate(input.expiresOn) },
      });
      return row.id;
    }, undefined, true);
  });

  routes.patch('/warranties/:id', mutate, async (req, res) => {
    const id = param(req, 'id');
    const input = z.strictObject({ expiresOn: dateOnly, details }).partial()
      .refine((value) => Object.keys(value).length > 0).parse(req.body);
    await write(db, req, res, 'WARRANTY_UPDATED', input, async (tx, actor) => {
      const result = await tx.warranty.updateMany({
        where: { id, ownerId: actor.id },
        data: { expiresOn: input.expiresOn ? dayAsDate(input.expiresOn) : undefined, details: input.details },
      });
      if (!result.count) missing();
      return id;
    });
  });

  routes.delete('/warranties/:id', mutate, async (req, res) => {
    const id = param(req, 'id');
    await write(db, req, res, 'WARRANTY_REMOVED', null, async (tx, actor) => {
      if (!(await tx.warranty.deleteMany({ where: { id, ownerId: actor.id } })).count) missing();
      return id;
    });
  });

  routes.get('/shopping-lists', async (req, res) => {
    const rows = pagination.parse(req.query);
    const data = await db.shoppingList.findMany({
      where: { ownerId: actorFrom(res).id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...windowFor(rows),
      select: { id: true, name: true, createdAt: true, _count: { select: { items: true } } },
    });
    res.json(paged(data.map(({ _count, ...list }) => ({ ...list, itemCount: _count.items })), rows));
  });

  const listName = z.strictObject({ name: z.string().trim().min(1).max(100) });
  routes.post('/shopping-lists', mutate, async (req, res) => {
    const input = listName.parse(req.body);
    await write(db, req, res, 'SHOPPING_LIST_CREATED', input, async (tx, actor) => {
      const list = await tx.shoppingList.create({ data: { ownerId: actor.id, ...input } });
      return list.id;
    }, undefined, true);
  });

  routes.patch('/shopping-lists/:id', mutate, async (req, res) => {
    const id = param(req, 'id');
    const input = listName.parse(req.body);
    await write(db, req, res, 'SHOPPING_LIST_RENAMED', input, async (tx, actor) => {
      if (!(await tx.shoppingList.updateMany({ where: { id, ownerId: actor.id }, data: input })).count) missing();
      return id;
    });
  });

  routes.delete('/shopping-lists/:id', mutate, async (req, res) => {
    const id = param(req, 'id');
    await write(db, req, res, 'SHOPPING_LIST_REMOVED', null, async (tx, actor) => {
      if (!(await tx.shoppingList.deleteMany({ where: { id, ownerId: actor.id } })).count) missing();
      return id;
    });
  });

  routes.get('/shopping-lists/:listId/items', async (req, res) => {
    const paging = pagination.parse(req.query);
    const id = param(req, 'listId');
    const ownerId = actorFrom(res).id;
    if (!await db.shoppingList.findFirst({ where: { id, ownerId }, select: { id: true } })) missing();
    const items = await db.shoppingListItem.findMany({
      where: { listId: id, list: { ownerId } }, orderBy: { id: 'asc' }, ...windowFor(paging),
      select: { id: true, name: true, quantity: true, checked: true },
    });
    res.json(paged(items, paging));
  });

  routes.post('/shopping-lists/:listId/items', mutate, async (req, res) => {
    const listId = param(req, 'listId');
    const input = itemFields.extend({ checked: z.boolean().default(false) }).parse(req.body);
    await write(db, req, res, 'SHOPPING_ITEM_ADDED', input, async (tx, actor) => {
      if (!await tx.shoppingList.findFirst({ where: { id: listId, ownerId: actor.id }, select: { id: true } })) missing();
      const row = await tx.shoppingListItem.create({ data: { listId, ...input } });
      return row.id;
    }, undefined, true);
  });

  routes.patch('/shopping-lists/:listId/items/:id', mutate, async (req, res) => {
    const id = param(req, 'id');
    const listId = param(req, 'listId');
    const input = itemFields.partial().refine((value) => Object.keys(value).length > 0).parse(req.body);
    await write(db, req, res, 'SHOPPING_ITEM_UPDATED', input, async (tx, actor) => {
      const result = await tx.shoppingListItem.updateMany({ where: { id, listId, list: { ownerId: actor.id } }, data: input });
      if (!result.count) missing();
      return id;
    });
  });

  routes.delete('/shopping-lists/:listId/items/:id', mutate, async (req, res) => {
    const id = param(req, 'id');
    const listId = param(req, 'listId');
    await write(db, req, res, 'SHOPPING_ITEM_REMOVED', null, async (tx, actor) => {
      const result = await tx.shoppingListItem.deleteMany({ where: { id, listId, list: { ownerId: actor.id } } });
      if (!result.count) missing();
      return id;
    });
  });

  routes.get('/family-shares', async (req, res) => {
    const paging = pagination.parse(req.query);
    const id = actorFrom(res).id;
    const rows = await db.familyShare.findMany({
      where: { OR: [{ ownerId: id }, { recipientId: id }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...windowFor(paging),
    });
    res.json(paged(rows.map((row) => ({
      id: row.id, direction: row.ownerId === id ? 'OUTGOING' : 'INCOMING',
      accountId: row.ownerId === id ? row.recipientId : row.ownerId,
      state: row.state, expiresAt: row.expiresAt, createdAt: row.createdAt,
      ...(row.ownerId === id && { receiptId: row.receiptId }),
    })), paging));
  });

  routes.post('/family-shares', mutate, async (req, res) => {
    const input = z.strictObject({ receiptId: uuid, recipientId: uuid }).parse(req.body);
    await write(db, req, res, 'FAMILY_SHARE_INVITED', input, async (tx, actor) => {
      if (actor.id === input.recipientId) throw new z.ZodError([{
        code: 'custom', path: ['recipientId'], message: 'Choose another account.',
      }]);
      await ownReceipt(tx, actor.id, input.receiptId);
      if (!await tx.user.findUnique({ where: { id: input.recipientId }, select: { id: true } })) missing();
      const now = new Date();
      await tx.familyShare.updateMany({
        where: { ...input, ownerId: actor.id, expiresAt: { lte: now }, state: { in: ['PENDING', 'ACCEPTED'] } },
        data: { state: 'REVOKED' },
      });
      const row = await tx.familyShare.create({
        data: { ...input, ownerId: actor.id, expiresAt: new Date(now.getTime() + 30 * 86_400_000) },
      });
      return row.id;
    }, undefined, true);
  });

  routes.post('/family-shares/:id/decision', mutate, async (req, res) => {
    const id = param(req, 'id');
    const input = z.strictObject({ accept: z.boolean() }).parse(req.body);
    await write(db, req, res, 'FAMILY_SHARE_DECIDED', input, async (tx, actor) => {
      const result = await tx.familyShare.updateMany({
        where: { id, recipientId: actor.id, expiresAt: { gt: new Date() }, state: 'PENDING' },
        data: { state: input.accept ? 'ACCEPTED' : 'DECLINED' },
      });
      if (!result.count) missing();
      return id;
    });
  });

  routes.delete('/family-shares/:id', mutate, async (req, res) => {
    const id = param(req, 'id');
    await write(db, req, res, 'FAMILY_SHARE_REVOKED', null, async (tx, actor) => {
      const result = await tx.familyShare.updateMany({
        where: { id, OR: [{ ownerId: actor.id }, { recipientId: actor.id }], state: { in: ['PENDING', 'ACCEPTED'] } },
        data: { state: 'REVOKED' },
      });
      if (!result.count) missing();
      return id;
    });
  });

  routes.get('/family-shares/:id/receipt', async (req, res) => {
    const id = param(req, 'id');
    const recipientId = actorFrom(res).id;
    const receipt = await db.$transaction(async (tx) => {
      const [share] = await tx.$queryRaw<Array<{ ownerId: string; receiptId: string; expiresAt: Date }>>`
        SELECT "ownerId", "receiptId", "expiresAt" FROM "tapora"."FamilyShare"
        WHERE id = ${id}::uuid AND "recipientId" = ${recipientId}::uuid AND state = 'ACCEPTED' FOR SHARE
      `;
      if (!share || share.expiresAt.getTime() <= Date.now()) missing();
      return ownerDetail(share.ownerId, share.receiptId, tx);
    });
    res.json(receipt);
  });

  return routes;
}
