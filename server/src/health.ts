import type { PrismaClient } from './generated/prisma/client.js';

const minimumSchema = '20261203020000';

export async function isReady(db: PrismaClient) {
  try {
    const [row] = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '1s'`;
      return tx.$queryRaw<Array<{ version: string; readable: boolean }>>`
        SELECT version, has_table_privilege(current_user, '"tapora"."Receipt"', 'SELECT') AS readable
        FROM "tapora"."PilotReadiness"
      `;
    }, { maxWait: 750, timeout: 2_000 });
    return Boolean(row?.readable && /^\d{14}_/.test(row.version) && row.version.slice(0, 14) >= minimumSchema);
  } catch {
    return false;
  }
}
