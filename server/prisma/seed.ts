import { createDatabase } from '../src/db.js';
import { createClient } from '@supabase/supabase-js';
import { simulatedSale } from '@tapora/shared';
import { readConfig } from '../src/config.js';
import { createReceiptService } from '../src/receipts.js';
import { digest } from '../src/security.js';

const config = readConfig();
const dbHost = new URL(config.DATABASE_URL).hostname;
const authHost = new URL(config.SUPABASE_URL).hostname;
const loopback = ['localhost', '127.0.0.1', '[::1]'];
const key = process.env.LOCAL_AUTH_ADMIN_KEY;
const password = process.env.LOCAL_DEMO_PASSWORD;
const terminalKey = process.env.LOCAL_TERMINAL_KEY;

if (config.NODE_ENV === 'production' || !loopback.includes(dbHost) || !loopback.includes(authHost) ||
    !key || !password || !terminalKey || !/^tpr_[A-Za-z0-9_-]{43}$/.test(terminalKey)) {
  throw new Error('Synthetic seeding requires the local development environment.');
}

const auth = createClient(config.SUPABASE_URL, key, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const db = createDatabase(config.DATABASE_URL);

try {
  const accounts = ['customer', 'customer2', 'cashier', 'owner', 'manager', 'admin'];
  const { data: existing, error } = await auth.auth.admin.listUsers({ perPage: 100 });
  if (error) throw error;
  const users = new Map<string, string>();
  for (const account of accounts) {
    const email = `${account}@tapora.test`;
    const match = existing.users.find((user) => user.email === email);
    if (match) {
      users.set(account, match.id);
    } else {
      const { data, error: createError } = await auth.auth.admin.createUser({
        email, password, email_confirm: true,
      });
      if (createError || !data.user) throw createError ?? new Error('Synthetic account was not created.');
      users.set(account, data.user.id);
    }
    const id = users.get(account);
    if (!id) throw new Error('Synthetic user ID missing.');
    await db.user.upsert({
      where: { id }, create: { id, isAdmin: account === 'admin' }, update: { isAdmin: account === 'admin' },
    });
  }

  const tenants = [
    {
      merchantId: 'b61b99e5-d721-475d-a8a6-aa984e88a001',
      storeId: 'b61b99e5-d721-475d-a8a6-aa984e88a002',
      terminalId: 'b61b99e5-d721-475d-a8a6-aa984e88a003',
      name: 'Chorsu Market',
      store: 'Tashkent · Chorsu',
      credentialHash: digest(terminalKey),
      members: [['owner', 'OWNER'], ['cashier', 'CASHIER']] as const,
    },
    {
      merchantId: 'b61b99e5-d721-475d-a8a6-aa984e88b001',
      storeId: 'b61b99e5-d721-475d-a8a6-aa984e88b002',
      terminalId: 'b61b99e5-d721-475d-a8a6-aa984e88b003',
      name: 'Registan Café',
      store: 'Samarkand · Registan',
      credentialHash: null,
      members: [['manager', 'MANAGER']] as const,
    },
  ];

  for (const tenant of tenants) {
    const { merchantId, storeId, terminalId } = tenant;
    await db.merchant.upsert({
      where: { id: merchantId }, create: { id: merchantId, name: tenant.name }, update: {},
    });
    await db.store.upsert({
      where: { id: storeId }, create: { id: storeId, merchantId, name: tenant.store }, update: {},
    });
    await db.terminal.upsert({
      where: { id: terminalId },
      create: { id: terminalId, merchantId, storeId, name: 'Register 01', credentialHash: tenant.credentialHash },
      update: { credentialHash: tenant.credentialHash },
    });
    for (const [account, role] of tenant.members) {
      const userId = users.get(account);
      if (!userId) throw new Error('Synthetic staff ID missing.');
      await db.staffMembership.upsert({
        where: { userId_merchantId: { userId, merchantId } },
        create: { userId, merchantId, role },
        update: { role },
      });
    }
  }

  const [tenant] = tenants;
  const cashierId = users.get('cashier');
  const customerId = users.get('customer');
  if (!tenant || !cashierId || !customerId) throw new Error('Synthetic receipt accounts missing.');
  const service = createReceiptService(db, config.APP_ORIGIN, () => {});
  const cashier = { type: 'USER' as const, id: cashierId };
  const sale = simulatedSale(tenant.terminalId, 'seed-welcome', new Date('2026-01-10T09:00:00.000Z'));
  const seeded = await service.ingest(cashier, sale, 'seed-welcome');
  if (seeded.created) {
    const handoff = await service.issue(cashier, seeded.receiptId, 'QR');
    const token = new URLSearchParams(new URL(handoff.url).hash.slice(1)).get('t');
    if (!token) throw new Error('Synthetic handoff was not generated.');
    await service.claim({ type: 'USER', id: customerId }, token, 'QR');
  }
  console.log('Seeded six local accounts, two merchants and a sample non-fiscal receipt.');
} finally {
  await db.$disconnect();
}
