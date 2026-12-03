import { readConfig } from './config.js';
import { createDatabase } from './db.js';
import { dispatchTelegram, reconcileTelegram, telegramConfig, telegramTransport } from './advanced/telegram.js';

const config = telegramConfig(process.env);
if (!config) throw new Error('Telegram delivery requires an operator-configured bot and chat bindings.');

const db = createDatabase(readConfig().DATABASE_URL);
try {
  const uncertain = await reconcileTelegram(db);
  if (uncertain > 0) console.log(`Telegram reports marked UNKNOWN: ${uncertain}`);
  const transport = telegramTransport(config.token);
  for (let count = 0; count < 50; count++) {
    const state = await dispatchTelegram(db, config.bindings, transport);
    if (!state) break;
    console.log(`Telegram report: ${state}`);
  }
} finally {
  await db.$disconnect();
}
