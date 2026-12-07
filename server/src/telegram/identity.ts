import { timingSafeEqual, createHash } from 'node:crypto';
import { telegramProvider } from '@tapora/shared';
import { uuid } from '@tapora/shared/validation';
import type { User } from '@supabase/supabase-js';
import type { Db } from '../advanced/common.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { ApiError, ensureUser } from '../security.js';

export const telegramClientId = 'tapora-telegram';
export const recentPasswordMs = 10 * 60_000;
export const equalSecret = (left: string, right: string) => timingSafeEqual(
  createHash('sha256').update(left).digest(), createHash('sha256').update(right).digest(),
);

export async function isPrivileged(db: Db, userId: string) {
  return Boolean(await db.user.findFirst({
    where: { id: userId, OR: [{ isAdmin: true }, { memberships: { some: {} } }] }, select: { id: true },
  }));
}

export async function isTelegramRestricted(db: Db, userId: string) {
  return Boolean(await db.user.findFirst({
    where: { id: userId, OR: [{ suspendedAt: { not: null } }, { isAdmin: true }, { memberships: { some: {} } }] },
    select: { id: true },
  }));
}

function methodsFromVerifiedJwt(token: string): Map<string, number> {
  const claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as { amr?: unknown };
  const methods = new Map<string, number>();
  if (Array.isArray(claims.amr)) {
    for (const entry of claims.amr) {
      if (entry && typeof entry.method === 'string' && Number.isSafeInteger(entry.timestamp)) {
        methods.set(entry.method, Math.max(methods.get(entry.method) ?? 0, entry.timestamp * 1_000));
      }
    }
  }
  return methods;
}

export function authFactors(user: User, token: string) {
  const methods = methodsFromVerifiedJwt(token);
  const claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as { aal?: unknown };
  const subjects = (user.identities ?? [])
    .filter((identity) => identity.provider === telegramProvider && uuid.safeParse(identity.id).success)
    .map((identity) => identity.id);
  return {
    subjects, oauthAt: methods.get('oauth'), passwordAt: methods.get('password'),
    aal2: claims.aal === 'aal2',
    verifiedEmail: Boolean(user.email && user.email_confirmed_at),
    emailPresent: Boolean(user.email),
    telegramOnlyIdentity: Boolean(user.identities?.length === 1 && subjects.length === 1),
  };
}

export function canRecoverWithPassword(actor: { verifiedEmail?: boolean; passwordAt?: number }) {
  const age = actor.passwordAt === undefined ? Infinity : Date.now() - actor.passwordAt;
  return actor.verifiedEmail && age >= -5_000 && age <= recentPasswordMs;
}

export async function authorizeTelegramSession(
  db: PrismaClient, userId: string, factors: ReturnType<typeof authFactors>, enabled: boolean,
) {
  if (!factors.oauthAt) return false;
  const [lastRevoked, current] = await Promise.all([
    db.telegramCustomer.findFirst({
      where: { revokedUserId: userId }, orderBy: { revokedAt: 'desc' }, select: { revokedAt: true },
    }),
    db.telegramCustomer.findUnique({ where: { userId }, select: { id: true } }),
  ]);
  if (!factors.subjects.length && !lastRevoked && !current) return false;
  const deny = () => new ApiError(403, 'TELEGRAM_SESSION_DENIED', 'This Telegram session cannot access Tapora.');
  if (!enabled || (lastRevoked?.revokedAt && factors.oauthAt <= lastRevoked.revokedAt.getTime()) ||
      await isPrivileged(db, userId)) throw deny();

  const now = new Date();
  if (current) {
    if (!factors.subjects.includes(current.id)) throw deny();
    return true;
  }
  const candidate = await db.telegramCustomer.findFirst({
    where: {
      id: { in: factors.subjects }, userId: null, revokedAt: null,
      OR: [
        ...(factors.verifiedEmail ? [{ linkUserId: userId, linkUntil: { gt: now } }] : []),
        ...(!factors.emailPresent && factors.telegramOnlyIdentity ? [{ linkUserId: null }] : []),
      ],
    },
    select: { id: true, linkUserId: true },
  });
  if (!candidate) throw deny();

  await db.$transaction(async (tx) => {
    // Serialize first attachment for this Auth UUID, including overlapping OAuth callbacks.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 17))::text`;
    if (await isPrivileged(tx, userId)) throw deny();
    const connected = await tx.telegramCustomer.findUnique({ where: { userId }, select: { id: true } });
    if (connected?.id === candidate.id) return;
    if (connected) throw deny();
    await ensureUser(tx, userId);
    const updated = await tx.telegramCustomer.updateMany({
      where: {
        id: candidate.id, userId: null, revokedAt: null, linkUserId: candidate.linkUserId,
        ...(candidate.linkUserId && { linkUntil: { gt: new Date() } }),
      },
      data: { userId, connectedAt: new Date(), linkUserId: null, linkUntil: null },
    });
    if (updated.count !== 1) throw deny();
    await tx.advancedEvent.create({
      data: { action: 'TELEGRAM_CONNECTED', actorId: userId, resourceId: candidate.id },
    });
    await tx.telegramNotice.createMany({
      data: [{
        eventKey: `SECURITY:LINK:${candidate.id}`, customerId: candidate.id, userId, kind: 'SECURITY',
      }],
      skipDuplicates: true,
    });
  });
  return true;
}
