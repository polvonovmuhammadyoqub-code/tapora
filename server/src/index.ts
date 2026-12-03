import { createApp } from './app.js';
import { readConfig } from './config.js';

const config = readConfig();
const { server, io, db } = createApp(config);

server.listen(config.PORT, '0.0.0.0', () => {
  console.log(`TAPORA listening on port ${config.PORT}`);
});

const stop = async () => {
  await io.close();
  await db.$disconnect();
};

process.once('SIGTERM', () => void stop());
process.once('SIGINT', () => void stop());
