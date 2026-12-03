import type { Request, Response } from 'express';
import { z } from 'zod';
import { identifier, maxReceiptTiyin, uuid } from '@tapora/shared/validation';
import type { Prisma, PrismaClient, StaffRole } from '../generated/prisma/client.js';
import { ApiError, digest, type Human, managers, requireRole } from '../security.js';

export type Db = Prisma.TransactionClient;
export type Mutation = (tx: Db, actor: Human) => Promise<string>;

export const actorFrom = (res: Response) => res.locals.actor as Human;
export const param = (req: Request, field: string) => uuid.parse(req.params[field]);
export const merchantFrom = (req: Request) => param(req, 'merchantId');
export const moneyInput = z.number().int().min(0).max(maxReceiptTiyin);
export const instant = z.iso.datetime({ offset: true, precision: 3 });
export const dateOnly = z.iso.date().refine((date) => date >= '1900-01-01' && date <= '2200-12-31');
export const dayAsDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
export const utcDay = (date: Date) => date.toISOString().slice(0, 10);
export const limit = z.string().regex(/^[1-9]\d?$/).transform(Number).optional().transform((value) => value ?? 30);
export const page = z.string().regex(/^[1-9]\d?$/).transform(Number).optional().transform((value) => value ?? 1);
export const pagination = z.strictObject({ limit, page });
export type Page = z.infer<typeof pagination>;

export function paged<T>(rows: T[], paging: Page) {
  return {
    items: rows.slice(0, paging.limit),
    page: paging.page,
    limit: paging.limit,
    hasMore: rows.length > paging.limit,
  };
}

export function windowFor(paging: Page) {
  return { skip: (paging.page - 1) * paging.limit, take: paging.limit + 1 };
}

export function missing(): never {
  throw new ApiError(404, 'NOT_FOUND', 'Resource not found.');
}

export function conflict(message: string): never {
  throw new ApiError(409, 'CONFLICT', message);
}

export async function requireAdmin(db: Db, userId: string) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { isAdmin: true } });
  if (!user?.isAdmin) throw new ApiError(403, 'FORBIDDEN', 'Administrator access is required.');
}

type Guard = { merchantId: string; roles?: StaffRole[] } | { admin: true };

export async function write(
  db: PrismaClient, req: Request, res: Response, action: string, input: unknown, run: Mutation,
  guard?: Guard, created = false,
) {
  const actor = actorFrom(res);
  const key = identifier.parse(req.get('Idempotency-Key'));
  const merchantId = guard && 'merchantId' in guard ? guard.merchantId : undefined;
  const scope = merchantId ? `${action}:${merchantId}` : action;
  const params = Object.entries(req.params).sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => [name, String(value).toLowerCase()]);
  const requestHash = digest(JSON.stringify([1, params, input]));
  const result = await db.$transaction(async (tx) => {
    if (guard && 'merchantId' in guard) await requireRole(tx, actor.id, guard.merchantId, guard.roles ?? managers, true);
    if (guard && 'admin' in guard) await requireAdmin(tx, actor.id);

    const reserved = await tx.$executeRaw`
      INSERT INTO "tapora"."AdvancedMutation" ("actorId", scope, key, "requestHash")
      VALUES (${actor.id}::uuid, ${scope}, ${key}, ${requestHash}) ON CONFLICT DO NOTHING
    `;
    const where = { actorId_scope_key: { actorId: actor.id, scope, key } };
    if (!reserved) {
      const existing = await tx.advancedMutation.findUniqueOrThrow({ where });
      if (existing.requestHash !== requestHash || !existing.resourceId) {
        throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Use the original key and payload for retries.');
      }
      return { id: existing.resourceId, replayed: true };
    }

    const id = await run(tx, actor);
    await tx.advancedMutation.update({ where, data: { resourceId: id } });
    await tx.advancedEvent.create({ data: { actorId: actor.id, merchantId, resourceId: id, action } });
    return { id, replayed: false };
  });

  res.status(created && !result.replayed ? 201 : 200).json(result);
}

export async function ownReceipt(db: Db, ownerId: string, receiptId: string) {
  const receipt = await db.receipt.findFirst({ where: { id: receiptId, claimedById: ownerId } });
  if (!receipt) missing();
  return receipt;
}

export async function lockSale(db: Db, receiptId: string, scope: { merchantId: string } | { ownerId: string }) {
  const merchantId = 'merchantId' in scope ? scope.merchantId : null;
  const ownerId = 'ownerId' in scope ? scope.ownerId : null;
  const results = await db.$queryRaw<Array<{
    id: string; merchantId: string; totalTiyin: bigint; occurredAt: Date; claimedById: string | null;
  }>>`
    SELECT id, "merchantId", "totalTiyin", "occurredAt", "claimedById" FROM "tapora"."Receipt"
    WHERE id = ${receiptId}::uuid AND (
      "merchantId" = ${merchantId}::uuid OR "claimedById" = ${ownerId}::uuid
    ) FOR UPDATE
  `;
  const receipt = results[0];
  if (!receipt) missing();
  return receipt;
}
