import type { PrismaClient } from './generated/prisma/client.js';

const minimumSchema = '20261206010000';

export function readinessError(error: unknown) {
  // Inspect typed driver fields only. Error messages and metadata can contain credentials.
  const { code, errorCode, meta } = (error ?? {}) as {
    code?: string; errorCode?: string;
    meta?: { code?: string; driverAdapterError?: { cause?: { kind?: string; originalCode?: string } } };
  };
  const driver = meta?.driverAdapterError?.cause;
  const codes = [code, errorCode, meta?.code, driver?.originalCode, driver?.kind];
  if (codes.some((value) => value && [
    'P1011', 'TlsConnectionError', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID',
    'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  ].includes(value))) return 'database_tls';
  if (codes.some((value) => value && ['P1000', '28P01', '28000', 'AuthenticationFailed'].includes(value))) {
    return 'database_authentication';
  }
  if (codes.some((value) => value && ['P1010', '42501', 'DatabaseAccessDenied'].includes(value))) {
    return 'database_permissions';
  }
  if (codes.some((value) => value && ['P2021', '42P01', 'TableDoesNotExist'].includes(value))) {
    return 'database_schema_missing';
  }
  if (codes.some((value) => value && [
    'P1001', 'P1002', 'P1017', 'P2024', 'P2028', '57014', 'ENOTFOUND', 'EAI_AGAIN',
    'ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'DatabaseNotReachable',
  ].includes(value))) return 'database_connection';
  if (code === 'ENOENT') return 'database_local_file_missing';
  return 'database_check_failed';
}

export async function checkReadiness(db: PrismaClient, telegram = false) {
  try {
    return await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '1s'`;
      const [row] = await tx.$queryRaw<Array<{ version: string; readable: boolean }>>`
        SELECT version, has_table_privilege(current_user, '"tapora"."Receipt"', 'SELECT') AS readable
        FROM "tapora"."PilotReadiness"
      `;
      if (!row || !/^\d{14}_/.test(row.version) || row.version.slice(0, 14) < minimumSchema) return 'schema_version';
      if (!row.readable) return 'receipt_permissions';
      const [handoffGrants] = await tx.$queryRaw<Array<{ ready: boolean }>>`
        SELECT has_table_privilege(current_user, '"tapora"."HandoffSession"', 'SELECT')
           AND has_table_privilege(current_user, '"tapora"."HandoffSession"', 'INSERT')
           AND has_column_privilege(current_user, '"tapora"."HandoffSession"', 'completedAt', 'UPDATE')
           AND has_column_privilege(current_user, '"tapora"."HandoffSession"', 'cancelledAt', 'UPDATE')
           AND has_table_privilege(current_user, '"tapora"."HandoffConnection"', 'SELECT')
           AND has_table_privilege(current_user, '"tapora"."HandoffConnection"', 'INSERT')
           AND has_column_privilege(current_user, '"tapora"."HandoffConnection"', 'approvedAt', 'UPDATE')
           AND has_column_privilege(current_user, '"tapora"."HandoffConnection"', 'guestUntil', 'UPDATE')
           AND has_column_privilege(current_user, '"tapora"."HandoffConnection"', 'savedAt', 'UPDATE') AS ready
      `;
      if (!handoffGrants?.ready) return 'handoff_permissions';
      const [onboardingGrants] = await tx.$queryRaw<Array<{ ready: boolean }>>`
        SELECT has_table_privilege(current_user, '"tapora"."BusinessApplication"', 'SELECT')
           AND has_table_privilege(current_user, '"tapora"."BusinessApplication"', 'INSERT')
           AND has_column_privilege(current_user, '"tapora"."BusinessApplication"', 'state', 'UPDATE')
           AND has_table_privilege(current_user, '"tapora"."StaffInvitation"', 'SELECT')
           AND has_table_privilege(current_user, '"tapora"."StaffInvitation"', 'INSERT')
           AND has_column_privilege(current_user, '"tapora"."StaffInvitation"', 'consumedAt', 'UPDATE')
           AND has_column_privilege(current_user, '"tapora"."User"', 'suspendedAt', 'UPDATE') AS ready
      `;
      if (!onboardingGrants?.ready) return 'onboarding_permissions';
      if (telegram) {
        const [telegramGrants] = await tx.$queryRaw<Array<{ ready: boolean }>>`
          SELECT has_table_privilege(current_user, '"tapora"."TelegramNotice"', 'SELECT')
             AND has_table_privilege(current_user, '"tapora"."TelegramNotice"', 'INSERT')
             AND has_table_privilege(current_user, '"tapora"."TelegramAuthChallenge"', 'UPDATE')
             AND has_table_privilege(current_user, '"tapora"."CashbackSettlement"', 'SELECT') AS ready
        `;
        if (!telegramGrants?.ready) return 'telegram_permissions';
      }
      return null;
    }, { maxWait: 3_000, timeout: 5_000 });
  } catch (error) {
    return readinessError(error);
  }
}
