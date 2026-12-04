import type { PrismaClient } from './generated/prisma/client.js';

const minimumSchema = '20261203020000';

export async function isReady(db: PrismaClient, telegram = false) {
  try {
    const [row] = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '1s'`;
      if (telegram) {
        const [telegramGrants] = await tx.$queryRaw<Array<{ ready: boolean }>>`
          SELECT has_table_privilege(current_user, '"tapora"."TelegramNotice"', 'SELECT')
             AND has_table_privilege(current_user, '"tapora"."TelegramNotice"', 'INSERT')
             AND has_table_privilege(current_user, '"tapora"."TelegramAuthChallenge"', 'UPDATE')
             AND has_table_privilege(current_user, '"tapora"."CashbackSettlement"', 'SELECT') AS ready
        `;
        if (!telegramGrants?.ready) return [];
      }
      return tx.$queryRaw<Array<{ version: string; readable: boolean }>>`
        SELECT version, has_table_privilege(current_user, '"tapora"."Receipt"', 'SELECT') AS readable
        FROM "tapora"."PilotReadiness"
      `;
    }, { maxWait: 750, timeout: 2_000 });
    const required = telegram ? '20261204000000' : minimumSchema;
    return Boolean(row?.readable && /^\d{14}_/.test(row.version) && row.version.slice(0, 14) >= required);
  } catch {
    return false;
  }
}
