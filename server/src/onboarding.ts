import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { claimToken, uuid } from '@tapora/shared/validation';
import { actorFrom, conflict, missing, param } from './advanced/common.js';
import type { Prisma, PrismaClient } from './generated/prisma/client.js';
import { databaseTime } from './receipts.js';
import { ApiError, digest, ensureUser, managers, randomClaimToken, requireRole, type Human } from './security.js';

const shortText = z.string().trim().min(2).max(120);
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const businessInput = z.strictObject({
  fullName: shortText,
  phone: z.string().trim().regex(/^\+?[\d ()-]{7,24}$/).refine((value) => (value.match(/\d/g)?.length ?? 0) >= 7),
  businessName: shortText,
  stir: z.string().trim().regex(/^\d{9}$/),
  branchName: shortText,
  details: z.string().trim().min(5).max(1200),
});

function verifiedEmail(actor: Human) {
  if (!actor.email || !actor.verifiedEmail || actor.telegramSession) {
    throw new ApiError(403, 'VERIFIED_IDENTITY_REQUIRED', 'Sign in with a verified email address.');
  }
  return actor.email;
}

export function auditPilot(tx: Prisma.TransactionClient, actor: Human, action: string, resourceId: string, merchantId?: string) {
  return tx.advancedEvent.create({ data: { actorId: actor.id, action, resourceId, merchantId } });
}

async function inviteLock(tx: Prisma.TransactionClient, merchantId: string, address: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`pilot-invite:${merchantId}:${address}`}, 91))::text`;
}

export async function revokeStaffInvitations(tx: Prisma.TransactionClient, merchantId: string, userId: string) {
  const addresses = await tx.staffInvitation.findMany({
    where: { merchantId, acceptedById: userId }, select: { email: true }, distinct: ['email'], orderBy: { email: 'asc' },
  });
  for (const { email } of addresses) await inviteLock(tx, merchantId, email);
  await tx.staffInvitation.updateMany({
    where: { merchantId, email: { in: addresses.map(({ email }) => email) }, consumedAt: null, revokedAt: null },
    data: { revokedAt: await databaseTime(tx) },
  });
}

async function activeBranch(tx: Prisma.TransactionClient, merchantId: string, storeId: string) {
  const result = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT s.id FROM "tapora"."Store" s JOIN "tapora"."Merchant" m ON m.id = s."merchantId"
    WHERE s.id = ${storeId}::uuid AND m.id = ${merchantId}::uuid AND s.active AND m."suspendedAt" IS NULL
    FOR SHARE OF s, m
  `;
  if (!result.length) missing();
}

export function applicantRoutes(db: PrismaClient, limit: RequestHandler) {
  const router = Router();

  router.get('/application', async (_req, res) => {
    const actor = actorFrom(res);
    verifiedEmail(actor);
    res.json(await db.businessApplication.findUnique({ where: { userId: actor.id } }));
  });

  router.post('/application', limit, async (req, res) => {
    const actor = actorFrom(res);
    verifiedEmail(actor);
    const input = businessInput.parse(req.body);
    const application = await db.$transaction(async (tx) => {
      await ensureUser(tx, actor.id);
      await tx.$queryRaw`SELECT id FROM "tapora"."User" WHERE id = ${actor.id}::uuid FOR UPDATE`;
      const prior = await tx.businessApplication.findUnique({ where: { userId: actor.id } });
      if (prior && prior.state !== 'REJECTED') conflict('A business application is already on file.');
      const row = prior
        ? await tx.businessApplication.update({ where: { id: prior.id }, data: { ...input, state: 'PENDING', reviewedAt: null } })
        : await tx.businessApplication.create({ data: { ...input, userId: actor.id } });
      await auditPilot(tx, actor, 'BUSINESS_APPLICATION_SUBMITTED', row.id);
      return row;
    });
    res.status(201).json(application);
  });

  router.post('/staff-invitations/accept', limit, async (req, res) => {
    const actor = actorFrom(res);
    const address = verifiedEmail(actor);
    const { token } = z.strictObject({ token: claimToken }).parse(req.body);
    const result = await db.$transaction(async (tx) => {
      const invitation = await tx.staffInvitation.findUnique({ where: { digest: digest(token) } });
      if (!invitation || invitation.email !== address) missing();
      const { id, merchantId, storeId } = invitation;
      await activeBranch(tx, merchantId, storeId);
      await inviteLock(tx, merchantId, address);
      await ensureUser(tx, actor.id);
      const [user] = await tx.$queryRaw<Array<{ isAdmin: boolean; suspendedAt: Date | null }>>`
        SELECT "isAdmin", "suspendedAt" FROM "tapora"."User" WHERE id = ${actor.id}::uuid FOR UPDATE
      `;
      if (!user || user.suspendedAt || user.isAdmin) throw new ApiError(403, 'FORBIDDEN', 'This account cannot accept staff invitations.');
      const now = await databaseTime(tx);
      const consumed = await tx.staffInvitation.updateMany({
        where: { id, consumedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now, acceptedById: actor.id },
      });
      if (!consumed.count) throw new ApiError(410, 'INVITATION_UNAVAILABLE', 'The invitation expired or was already used.');
      const inserted = await tx.staffMembership.createMany({
        data: [{ userId: actor.id, merchantId, storeId, role: 'CASHIER' }], skipDuplicates: true,
      });
      if (!inserted.count) conflict('This account already has a membership in that business.');
      await tx.staffInvitation.updateMany({
        where: { merchantId, email: address, consumedAt: null, revokedAt: null }, data: { revokedAt: now },
      });
      await auditPilot(tx, actor, 'CASHIER_INVITATION_ACCEPTED', id, merchantId);
      return { merchantId, storeId, role: 'CASHIER' };
    });
    res.json(result);
  });
  return router;
}

export function cashierInvitationRoutes(db: PrismaClient, limit: RequestHandler, origin: string) {
  const router = Router({ mergeParams: true });

  router.post('/', limit, async (req, res) => {
    const actor = actorFrom(res);
    verifiedEmail(actor);
    const merchantId = param(req, 'merchantId');
    const { email: address, storeId } = z.strictObject({ email, storeId: uuid }).parse(req.body);
    const token = randomClaimToken();
    const invitation = await db.$transaction(async (tx) => {
      await requireRole(tx, actor.id, merchantId, managers, true);
      await activeBranch(tx, merchantId, storeId);
      await inviteLock(tx, merchantId, address);
      const now = await databaseTime(tx);
      await tx.staffInvitation.updateMany({
        where: { merchantId, email: address, consumedAt: null, revokedAt: null }, data: { revokedAt: now },
      });
      const row = await tx.staffInvitation.create({
        data: { merchantId, storeId, email: address, digest: digest(token), expiresAt: new Date(now.getTime() + 24 * 60 * 60_000) },
        select: { id: true, expiresAt: true },
      });
      await auditPilot(tx, actor, 'CASHIER_INVITATION_ISSUED', row.id, merchantId);
      return row;
    });
    const url = new URL('/cashier/', origin);
    url.hash = new URLSearchParams({ invite: token }).toString();
    res.status(201).json({ ...invitation, url: url.href });
  });

  router.delete('/:id', limit, async (req, res) => {
    const actor = actorFrom(res);
    verifiedEmail(actor);
    const merchantId = param(req, 'merchantId');
    const id = uuid.parse(req.params.id);
    await db.$transaction(async (tx) => {
      await requireRole(tx, actor.id, merchantId, managers, true);
      const result = await tx.staffInvitation.updateMany({
        where: { id, merchantId, consumedAt: null, revokedAt: null }, data: { revokedAt: await databaseTime(tx) },
      });
      if (!result.count) missing();
      await auditPilot(tx, actor, 'CASHIER_INVITATION_REVOKED', id, merchantId);
    });
    res.status(204).end();
  });
  return router;
}
