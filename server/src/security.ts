import { createHash, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { Prisma, PrismaClient, StaffRole } from './generated/prisma/client.js';
import type { Config } from './config.js';
import { authFactors, authorizeTelegramSession } from './telegram/identity.js';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export type Human = {
  type: 'USER'; id: string; telegramSession?: boolean; passwordAt?: number; verifiedEmail?: boolean;
};
export type Actor = Human | { type: 'TERMINAL'; id: string; credentialHash: string };
export const managers: StaffRole[] = ['OWNER', 'MANAGER'];

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const randomClaimToken = () => randomBytes(32).toString('base64url');

export function createAuth(config: Config, db: PrismaClient) {
  const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(5_000) }) },
  });

  let verifications = 0;

  async function verifyHuman(token: string): Promise<Human> {
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || token.length > 8_192) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Use a valid access token.');
    }
    if (verifications >= 24) throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Sign-in verification is temporarily unavailable.');
    verifications++;
    try {
      const { data, error } = await supabase.auth.getUser(token);
      if (error && (!error.status || error.status >= 500 || error.status === 429)) {
        throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Sign-in verification is temporarily unavailable.');
      }
      if (!data.user || data.user.is_anonymous) {
        throw new ApiError(401, 'UNAUTHENTICATED', 'Use a valid access token.');
      }
      const factors = authFactors(data.user, token);
      const telegramSession = await authorizeTelegramSession(db, data.user.id, factors, config.TELEGRAM_AUTH_ENABLED);
      return {
        type: 'USER', id: data.user.id, telegramSession,
        passwordAt: factors.passwordAt, verifiedEmail: factors.verifiedEmail,
      };
    } finally {
      verifications--;
    }
  }

  async function authenticate(authorization: string | undefined, allowTerminal = false): Promise<Actor> {
    const token = /^Bearer (\S+)$/i.exec(authorization ?? '')?.[1];
    if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'A bearer credential is required.');
    if (allowTerminal && /^tpr_[A-Za-z0-9_-]{43}$/.test(token)) {
      const credentialHash = digest(token);
      const terminal = await db.terminal.findUnique({
        where: { credentialHash, active: true, store: { active: true } },
        select: { id: true },
      });
      if (!terminal) throw new ApiError(401, 'UNAUTHENTICATED', 'Use an active terminal credential.');
      return { type: 'TERMINAL', id: terminal.id, credentialHash };
    }
    return verifyHuman(token);
  }

  return { authenticate, verifyHuman };
}

export async function requireRole(
  db: Prisma.TransactionClient, userId: string, merchantId: string, roles: StaffRole[], lock = false,
) {
  const membership = lock
    ? (await db.$queryRaw<Array<{ role: StaffRole }>>`
        SELECT role FROM "tapora"."StaffMembership"
        WHERE "userId" = ${userId}::uuid AND "merchantId" = ${merchantId}::uuid FOR SHARE
      `)[0]
    : await db.staffMembership.findUnique({
      where: { userId_merchantId: { userId, merchantId } },
      select: { role: true },
    });
  if (!membership) throw new ApiError(404, 'NOT_FOUND', 'Resource not found.');
  if (!roles.includes(membership.role)) throw new ApiError(403, 'FORBIDDEN', 'Your role cannot perform this action.');
}

export async function ensureUser(db: Prisma.TransactionClient, userId: string) {
  await db.$executeRaw`
    INSERT INTO "tapora"."User" (id) VALUES (${userId}::uuid) ON CONFLICT (id) DO NOTHING
  `;
}
