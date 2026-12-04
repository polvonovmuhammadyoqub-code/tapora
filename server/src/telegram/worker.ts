import type { PrismaClient } from '../generated/prisma/client.js';
import { log } from '../logging.js';
import type { ReceiptLinks } from './links.js';
import { dispatchNotice, pruneBotEvents, queueScheduledNotices, reconcileNotices } from './notices.js';
import type { TelegramBot } from './transport.js';

export function startTelegramWorker(db: PrismaClient, bot: TelegramBot, links: ReceiptLinks) {
  let nextMaintenance = 0;
  let nextPrune = 0;
  let inProgress: Promise<void> | undefined;
  let stopping = false;

  async function tick() {
    const now = Date.now();
    if (now >= nextMaintenance) {
      await reconcileNotices(db);
      await queueScheduledNotices(db);
      nextMaintenance = now + 60_000;
    }
    if (now >= nextPrune) {
      await pruneBotEvents(db);
      nextPrune = now + 60 * 60_000;
    }
    for (let handled = 0; handled < 10 && !stopping; handled++) {
      if (!await dispatchNotice(db, bot, links)) break;
    }
  }

  function schedule() {
    if (inProgress) return;
    inProgress = tick().catch(() => log('warn', 'telegram_dispatch_unavailable')).finally(() => { inProgress = undefined; });
  }
  // Poll durable events in the existing web service. No extra Render worker is needed.
  const timer = setInterval(schedule, 3_000);
  timer.unref();

  return async () => {
    stopping = true;
    clearInterval(timer);
    await inProgress;
  };
}
