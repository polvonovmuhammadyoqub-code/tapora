import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { uuid } from '@tapora/shared/validation';
import { actorFrom, conflict, missing, paged, pagination, param, windowFor } from './advanced/common.js';
import { Prisma, type PrismaClient } from './generated/prisma/client.js';
import { auditPilot, revokeStaffInvitations } from './onboarding.js';
import { databaseTime } from './receipts.js';
import { ApiError, digest, randomClaimToken, type Human } from './security.js';

const name = z.string().trim().min(2).max(120);
const editable = <T extends z.ZodRawShape>(fields: T) =>
  z.strictObject(fields).partial().refine((value) => Object.keys(value).length > 0);

export async function requirePilotAdmin(db: Prisma.TransactionClient, actor: Human) {
  const user = await db.user.findUnique({ where: { id: actor.id }, select: { isAdmin: true, suspendedAt: true } });
  if (!user?.isAdmin || user.suspendedAt || actor.telegramSession) {
    throw new ApiError(403, 'FORBIDDEN', 'Administrator access is required.');
  }
  if (!actor.aal2 || !actor.verifiedEmail) {
    throw new ApiError(403, 'MFA_REQUIRED', 'Verify your administrator multifactor sign-in.');
  }
}

export function pilotAdminRoutes(db: PrismaClient, limit: RequestHandler) {
  const router = Router();
  const terminalFields = { id: true, publicId: true, merchantId: true, storeId: true, name: true, active: true } as const;

  router.get('/stats', async (_req, res) => {
    const [merchants, branches, terminals, users, receipts, pendingApplications] = await db.$transaction([
      db.merchant.count(), db.store.count(), db.terminal.count(), db.user.count(), db.receipt.count(),
      db.businessApplication.count({ where: { state: 'PENDING' } }),
    ]);
    res.json({ merchants, branches, terminals, users, receipts, pendingApplications });
  });

  router.get('/applications', async (req, res) => {
    const { state, ...page } = pagination.extend({
      state: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED']).optional(),
    }).parse(req.query);
    const rows = await db.businessApplication.findMany({
      where: { state }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...windowFor(page),
    });
    res.json(paged(rows, page));
  });

  router.post('/applications/:id/review', limit, async (req, res) => {
    const id = param(req, 'id');
    const { decision } = z.strictObject({ decision: z.enum(['APPROVED', 'REJECTED']) }).parse(req.body);
    const actor = actorFrom(res);
    const row = await db.$transaction(async (tx) => {
      await requirePilotAdmin(tx, actor);
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "tapora"."BusinessApplication" WHERE id = ${id}::uuid FOR UPDATE
      `;
      if (!rows.length) missing();
      const application = await tx.businessApplication.findUniqueOrThrow({ where: { id } });
      if (application.state !== 'PENDING') conflict('Only pending applications may be reviewed.');
      let merchantId: string | undefined;
      if (decision === 'APPROVED') {
        const user = await tx.user.findUnique({ where: { id: application.userId }, select: { suspendedAt: true, isAdmin: true } });
        if (!user || user.suspendedAt || user.isAdmin) conflict('The applicant cannot receive a business membership.');
        const merchant = await tx.merchant.create({
          data: { name: application.businessName, stir: application.stir,
            stores: { create: { name: application.branchName } },
            memberships: { create: { userId: application.userId, role: 'OWNER' } } },
        });
        merchantId = merchant.id;
      }
      const reviewed = await tx.businessApplication.update({
        where: { id }, data: { state: decision, merchantId, reviewedAt: await databaseTime(tx) },
      });
      await auditPilot(tx, actor, `BUSINESS_APPLICATION_${decision}`, id, merchantId);
      return reviewed;
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        conflict('An approved business already uses this STIR.');
      }
      throw error;
    });
    res.json(row);
  });

  router.get('/merchants', async (req, res) => {
    const page = pagination.parse(req.query);
    const rows = await db.merchant.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }], ...windowFor(page),
      include: { _count: { select: { stores: true, memberships: true } } },
    });
    res.json(paged(rows, page));
  });

  router.patch('/merchants/:id', limit, async (req, res) => {
    const id = param(req, 'id');
    const input = editable({ name, suspended: z.boolean() }).parse(req.body);
    const actor = actorFrom(res);
    const row = await db.$transaction(async (tx) => {
      await requirePilotAdmin(tx, actor);
      const now = await databaseTime(tx);
      const result = await tx.merchant.updateMany({
        where: { id }, data: { name: input.name, suspendedAt: input.suspended === undefined ? undefined : input.suspended ? now : null },
      });
      if (!result.count) missing();
      if (input.suspended !== undefined) {
        await tx.businessApplication.updateMany({
          where: { merchantId: id }, data: { state: input.suspended ? 'SUSPENDED' : 'APPROVED', reviewedAt: now },
        });
        if (input.suspended) {
          await tx.staffInvitation.updateMany({
            where: { merchantId: id, consumedAt: null, revokedAt: null }, data: { revokedAt: now },
          });
        }
      }
      await auditPilot(tx, actor, input.suspended === undefined ? 'MERCHANT_UPDATED'
        : input.suspended ? 'MERCHANT_SUSPENDED' : 'MERCHANT_REACTIVATED', id, id);
      return tx.merchant.findUniqueOrThrow({ where: { id } });
    });
    res.json(row);
  });

  router.get('/merchants/:id/branches', async (req, res) => {
    const id = param(req, 'id');
    const page = pagination.parse(req.query);
    res.json(paged(await db.store.findMany({
      where: { merchantId: id }, orderBy: [{ name: 'asc' }, { id: 'asc' }], ...windowFor(page),
    }), page));
  });

  router.post('/merchants/:id/branches', limit, async (req, res) => {
    const merchantId = param(req, 'id');
    const input = z.strictObject({ name }).parse(req.body);
    const actor = actorFrom(res);
    const row = await db.$transaction(async (tx) => {
      await requirePilotAdmin(tx, actor);
      if (!await tx.merchant.findUnique({ where: { id: merchantId }, select: { id: true } })) missing();
      const branch = await tx.store.create({ data: { ...input, merchantId } });
      await auditPilot(tx, actor, 'ADMIN_BRANCH_CREATED', branch.id, merchantId);
      return branch;
    });
    res.status(201).json(row);
  });

  router.patch('/branches/:id', limit, async (req, res) => {
    const id = param(req, 'id');
    const input = editable({ name, active: z.boolean() }).parse(req.body);
    const actor = actorFrom(res);
    const row = await db.$transaction(async (tx) => {
      await requirePilotAdmin(tx, actor);
      if (!(await tx.store.updateMany({ where: { id }, data: input })).count) missing();
      const branch = await tx.store.findUniqueOrThrow({ where: { id } });
      await auditPilot(tx, actor, 'ADMIN_BRANCH_UPDATED', id, branch.merchantId);
      return branch;
    });
    res.json(row);
  });

  router.get('/terminals', async (req, res) => {
    const { merchantId, ...page } = pagination.extend({ merchantId: uuid.optional() }).parse(req.query);
    res.json(paged(await db.terminal.findMany({
      where: { merchantId }, orderBy: [{ name: 'asc' }, { id: 'asc' }], ...windowFor(page), select: terminalFields,
    }), page));
  });

  router.post('/terminals', limit, async (req, res) => {
    const { merchantId, storeId, name: label } = z.strictObject({ merchantId: uuid, storeId: uuid, name }).parse(req.body);
    const actor = actorFrom(res);
    const row = await db.$transaction(async (tx) => {
      await requirePilotAdmin(tx, actor);
      const scope = await tx.store.findFirst({ where: {
        id: storeId, merchantId, active: true, merchant: { suspendedAt: null },
      }, select: { id: true } });
      if (!scope) missing();
      const terminal = await tx.terminal.create({ data: { merchantId, storeId, name: label }, select: terminalFields });
      await auditPilot(tx, actor, 'ADMIN_TERMINAL_CREATED', terminal.id, merchantId);
      return terminal;
    });
    res.status(201).json(row);
  });

  router.patch('/terminals/:id', limit, async (req, res) => {
    const id = param(req, 'id');
    const input = editable({ name, active: z.boolean() }).parse(req.body);
    const actor = actorFrom(res);
    const row = await db.$transaction(async (tx) => {
      await requirePilotAdmin(tx, actor);
      if (!(await tx.terminal.updateMany({ where: { id }, data: input })).count) missing();
      const terminal = await tx.terminal.findUniqueOrThrow({ where: { id }, select: terminalFields });
      await auditPilot(tx, actor, 'ADMIN_TERMINAL_UPDATED', id, terminal.merchantId);
      return terminal;
    });
    res.json(row);
  });

  async function agent(id: string, actor: Human, credential?: string) {
    return db.$transaction(async (tx) => {
      await requirePilotAdmin(tx, actor);
      const result = await tx.terminal.updateMany({
        where: { id, ...(credential && { active: true, store: { active: true, merchant: { suspendedAt: null } } }) },
        data: { credentialHash: credential ? digest(credential) : null },
      });
      if (!result.count) missing();
      const terminal = await tx.terminal.findUniqueOrThrow({ where: { id }, select: terminalFields });
      await auditPilot(tx, actor, credential ? 'AGENT_CREDENTIAL_ISSUED' : 'AGENT_CREDENTIAL_REVOKED', id, terminal.merchantId);
      return terminal;
    });
  }

  router.post('/terminals/:id/agent', limit, async (req, res) => {
    const credential = `tpr_${randomClaimToken()}`;
    const terminal = await agent(param(req, 'id'), actorFrom(res), credential);
    res.status(201).json({ terminal, credential });
  });

  router.delete('/terminals/:id/agent', limit, async (req, res) => {
    await agent(param(req, 'id'), actorFrom(res));
    res.status(204).end();
  });

  router.get('/users', async (req, res) => {
    const page = pagination.parse(req.query);
    const rows = await db.user.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...windowFor(page),
      include: { memberships: { select: { merchantId: true, storeId: true, role: true } } },
    });
    res.json(paged(rows, page));
  });

  router.patch('/users/:id', limit, async (req, res) => {
    const id = param(req, 'id');
    const { suspended } = z.strictObject({ suspended: z.boolean() }).parse(req.body);
    const actor = actorFrom(res);
    const row = await db.$transaction(async (tx) => {
      await requirePilotAdmin(tx, actor);
      const updated = await tx.user.updateMany({
        where: { id, isAdmin: false }, data: { suspendedAt: suspended ? await databaseTime(tx) : null },
      });
      if (!updated.count) missing();
      await auditPilot(tx, actor, suspended ? 'USER_SUSPENDED' : 'USER_REACTIVATED', id);
      return tx.user.findUniqueOrThrow({ where: { id } });
    });
    res.json(row);
  });

  router.patch('/merchants/:merchantId/staff/:id', limit, async (req, res) => {
    const merchantId = param(req, 'merchantId');
    const userId = param(req, 'id');
    const { role } = z.strictObject({ role: z.literal('MANAGER') }).parse(req.body);
    const actor = actorFrom(res);
    await db.$transaction(async (tx) => {
      await requirePilotAdmin(tx, actor);
      const changed = await tx.staffMembership.updateMany({
        where: { merchantId, userId, role: { in: ['CASHIER', 'MANAGER'] }, user: { suspendedAt: null, isAdmin: false },
          merchant: { suspendedAt: null } },
        data: { role, storeId: null },
      });
      if (!changed.count) missing();
      await auditPilot(tx, actor, 'MANAGER_ASSIGNED', userId, merchantId);
    });
    res.status(204).end();
  });

  router.delete('/merchants/:merchantId/staff/:id', limit, async (req, res) => {
    const merchantId = param(req, 'merchantId');
    const userId = param(req, 'id');
    const actor = actorFrom(res);
    await db.$transaction(async (tx) => {
      await requirePilotAdmin(tx, actor);
      await revokeStaffInvitations(tx, merchantId, userId);
      const changed = await tx.staffMembership.deleteMany({ where: { merchantId, userId, role: { not: 'OWNER' } } });
      if (!changed.count) missing();
      await auditPilot(tx, actor, 'ADMIN_STAFF_REVOKED', userId, merchantId);
    });
    res.status(204).end();
  });

  router.get('/security-events', async (req, res) => {
    const page = pagination.parse(req.query);
    const rows = await db.advancedEvent.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...windowFor(page),
    });
    res.json(paged(rows, page));
  });

  return router;
}
