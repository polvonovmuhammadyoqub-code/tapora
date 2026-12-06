import { log } from './logging.js';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { startTelegramWorker } from './telegram/worker.js';

const config = readConfig();
const { server, io, db, telegram } = createApp(config);
const stopTelegram = telegram ? startTelegramWorker(db, telegram.bot, telegram.links) : undefined;

server.listen(config.PORT, '0.0.0.0', () => {
  log('info', 'server_started', { port: config.PORT });
});

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  log('info', 'server_draining');
  const deadline = setTimeout(() => {
    log('error', 'shutdown_deadline');
    process.exit(1);
  }, 20_000);
  deadline.unref();
  try {
    await Promise.all([io.close(), stopTelegram?.()]);
    await db.$disconnect();
  } catch {
    log('error', 'shutdown_failed');
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
  }
};

process.once('SIGTERM', () => void stop());
process.once('SIGINT', () => void stop());
