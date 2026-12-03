import { createHash, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { Prisma, PrismaClient, StaffRole } from './generated/prisma/client.js';
import type { Config } from './config.js';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export type Human = { type: 'USER'; id: string };
export type Actor = Human | { type: 'TERMINAL'; id: string };
export const writers: StaffRole[] = ['OWNER', 'MANAGER', 'CASHIER'];
export const managers: StaffRole[] = ['OWNER', 'MANAGER'];

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const randomClaimToken = () => randomBytes(32).toString('base64url');

export function createAuth(config: Config, db: PrismaClient) {
  const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(5_000) }) },
  });

  async function verifyHuman(token: string): Promise<Human> {
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || token.length > 8_192) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Use a valid access token.');
    }
    const { data, error } = await supabase.auth.getUser(token);
    if (error && (!error.status || error.status >= 500 || error.status === 429)) {
      throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Sign-in verification is temporarily unavailable.');
    }
    if (!data.user || data.user.is_anonymous) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Use a valid access token.');
    }
    return { type: 'USER', id: data.user.id };
  }

  async function authenticate(authorization: string | undefined, allowTerminal = false): Promise<Actor> {
    const token = /^Bearer (\S+)$/i.exec(authorization ?? '')?.[1];
    if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'A bearer credential is required.');
    if (allowTerminal && /^tpr_[A-Za-z0-9_-]{43}$/.test(token)) {
      const terminal = await db.terminal.findUnique({
        where: { credentialHash: digest(token), active: true, store: { active: true } },
        select: { id: true },
      });
      if (!terminal) throw new ApiError(401, 'UNAUTHENTICATED', 'Use an active terminal credential.');
      return { type: 'TERMINAL', id: terminal.id };
    }
    return verifyHuman(token);
  }

  return { authenticate, verifyHuman };
}

export async function requireRole(db: Prisma.TransactionClient, userId: string, merchantId: string, roles: StaffRole[]) {
  const membership = await db.staffMembership.findUnique({
    where: { userId_merchantId: { userId, merchantId } },
    select: { role: true },
  });
  if (!membership) throw new ApiError(404, 'NOT_FOUND', 'Resource not found.');
  if (!roles.includes(membership.role)) throw new ApiError(403, 'FORBIDDEN', 'Your role cannot perform this action.');
}
