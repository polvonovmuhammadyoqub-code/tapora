import { accessSync } from 'node:fs';
import { resolve } from 'node:path';
import { createDemoMarket } from './demo-market.js';

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT.');
const dist = resolve('apps/demo-pos/dist');
accessSync(resolve(dist, 'index.html'));
const origin = process.env.DEMO_POS_ORIGIN ?? `http://localhost:${port}`;
const app = createDemoMarket({
  origin, dist, operatorKey: process.env.DEMO_POS_OPERATOR_KEY ?? '',
  trustProxy: process.env.DEMO_POS_TRUST_PROXY === '1',
});
const server = app.listen(port, '0.0.0.0', () => console.log('Tapora Market demo listening on port %d', port));
process.once('SIGTERM', () => server.close());
