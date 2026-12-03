import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

export function createDatabase(connectionString: string) {
  const adapter = new PrismaPg(
    { connectionString, max: 5, connectionTimeoutMillis: 2_000, statement_timeout: 10_000 },
    { schema: 'tapora' },
  );
  return new PrismaClient({ adapter });
}
