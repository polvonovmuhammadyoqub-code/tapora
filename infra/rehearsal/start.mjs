import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { localEnv } from '../../scripts/local-env.mjs';
import { readConfig } from '../../server/dist/config.js';

const origin = new URL(process.env.RENDER_EXTERNAL_URL ?? process.env.REHEARSAL_ORIGIN ?? '');
const port = Number(process.env.PORT ?? '10000');
const access = process.env.REHEARSAL_ACCESS_PASSWORD;
const password = process.env.REHEARSAL_ACCOUNT_PASSWORD;
if (!/^[A-Za-z0-9_-]{24,128}$/.test(access ?? '') ||
    !/^[A-Za-z0-9_-]{24,128}$/.test(password ?? '') || access === password ||
    origin.href !== origin.origin + '/' || origin.protocol !== 'https:' ||
    !Number.isInteger(port) || port < 1024 || port > 65535 || [54321, 54322, 54329].includes(port)) {
  throw new Error('Set the HTTPS rehearsal origin, a valid PORT and two distinct rehearsal passwords.');
}

const home = await mkdtemp(join(tmpdir(), 'tapora-rehearsal-'));
const pg = join(home, 'pg');
const children = new Set();
const listeners = [];
let app;
let stopping = false;
let stage = 'initialization';
const setup = localEnv();
const env = {
  PATH: process.env.PATH, HOME: home, LANG: 'C.UTF-8',
  NODE_ENV: 'development', TELEGRAM_AUTH_ENABLED: 'false', TRUST_PROXY_HOPS: '0',
  ...setup, LOCAL_DEMO_PASSWORD: password, APP_ORIGIN: origin.origin,
};
const authEnv = {
  PATH: env.PATH, HOME: home, GOTRUE_DB_DRIVER: 'postgres', GOTRUE_DB_NAMESPACE: 'auth',
  GOTRUE_DB_DATABASE_URL: setup.DATABASE_URL.replace('?schema=tapora', '?search_path=auth'),
  GOTRUE_DB_MIGRATIONS_PATH: '/opt/gotrue/migrations',
  GOTRUE_API_HOST: '127.0.0.1', GOTRUE_API_PORT: '54322', API_EXTERNAL_URL: origin.origin + '/auth/v1',
  GOTRUE_SITE_URL: origin.origin, GOTRUE_JWT_SECRET: setup.AUTH_JWT_SECRET,
  GOTRUE_JWT_ADMIN_ROLES: 'service_role', GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated',
  GOTRUE_JWT_AUD: 'authenticated', GOTRUE_DISABLE_SIGNUP: 'true', GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true',
};
const runtimePassword = randomBytes(24).toString('hex');
const cookie = randomBytes(32).toString('hex');

function start(command, args, options = {}) {
  const child = spawn(command, args, { env, stdio: ['pipe', 'ignore', 'ignore'], ...options });
  children.add(child);
  child.once('close', () => children.delete(child));
  return child;
}

function run(command, args, input = '', options) {
  return new Promise((resolve, reject) => {
    const child = start(command, args, options);
    const deadline = setTimeout(() => child.kill('SIGKILL'), 75_000);
    child.once('error', reject);
    child.once('close', (code) => {
      clearTimeout(deadline);
      if (code === 0) resolve();
      else reject(new Error('Startup command failed.'));
    });
    child.stdin.on('error', reject);
    child.stdin.end(input);
  });
}

function service(command, args, options) {
  const child = start(command, args, options);
  child.stdin.end();
  child.once('error', () => void stop(1));
  child.once('exit', () => { if (!stopping) void stop(1); });
}

function listen(server, port, host) {
  listeners.push(server);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
}

async function stop(code) {
  if (stopping) return;
  stopping = true;
  if (code) console.error('Synthetic rehearsal stopped during ' + stage + '.');
  if (app) await Promise.race([app.io.close(), delay(1000)]);
  for (const server of listeners) {
    server.close();
    server.closeAllConnections();
  }
  await app?.db.$disconnect().catch(() => {});
  for (const child of children) child.kill('SIGTERM');
  for (let count = 0; count < 30 && children.size; count++) await delay(100);
  for (const child of children) child.kill('SIGKILL');
  await rm(home, { recursive: true, force: true }).catch(() => {});
  process.exit(code);
}
process.on('SIGTERM', () => void stop(0));
process.on('SIGINT', () => void stop(0));

async function waitFor(probe) {
  for (let count = 0; count < 75; count++) {
    if (await probe().catch(() => false)) return;
    await delay(500);
  }
  throw new Error('Startup deadline exceeded.');
}

function proxyAuth(req, res) {
  const headers = { ...req.headers };
  delete headers.cookie;
  const upstream = request({
    hostname: '127.0.0.1', port: 54322, path: req.url.slice('/auth/v1'.length),
    method: req.method, headers, timeout: 10_000,
  }, (reply) => {
    res.writeHead(reply.statusCode, reply.headers);
    reply.pipe(res);
  });
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => { if (!res.headersSent) res.writeHead(503); res.end(); });
  req.pipe(upstream);
}

function equal(left, right) {
  const input = Buffer.from(left ?? '');
  const wanted = Buffer.from(right);
  return input.length === wanted.length && timingSafeEqual(input, wanted);
}

function admitted(req) {
  return (req.headers.cookie ?? '').split(';').some((value) => equal(value.trim(), '__Host-tapora-rehearsal=' + cookie));
}

const health = 'http://127.0.0.1:54322/health';
const authReady = async () => (await fetch(health, { signal: AbortSignal.timeout(1500) })).ok;
const sql = ['-Xwq', '-h','127.0.0.1','-p','54329','-U','tapora','-d','tapora','-v','ON_ERROR_STOP=1'];
try {
  stage = 'local PostgreSQL bootstrap';
  const pwfile = join(home, 'pg-password');
  await writeFile(pwfile, setup.POSTGRES_PASSWORD, { mode: 0o600 });
  await run('initdb', ['-D',pg,'--username=tapora','--auth-local=peer','--auth-host=scram-sha-256','--pwfile='+pwfile,'--no-locale','--encoding=UTF8']);
  await rm(pwfile);
  service('postgres', ['-D',pg,'-h','127.0.0.1','-p','54329','-k',home,
    '-c','shared_buffers=24MB','-c','max_connections=20','-c','work_mem=1MB','-c','maintenance_work_mem=16MB']);
  const pgEnv = { ...env, PGCONNECT_TIMEOUT: '2', PGPASSWORD: setup.POSTGRES_PASSWORD };
  await waitFor(() => run('pg_isready',['-h','127.0.0.1','-p','54329'], '', { env: pgEnv }).then(() => true));
  await run('psql', [...sql,'-d','postgres','-c','CREATE DATABASE tapora'], '', { env: pgEnv });
  await run('psql', [...sql, '-f', 'infra/local-auth-schema.sql'], '', { env: pgEnv });
  stage = 'local GoTrue bootstrap';
  await run('tapora-gotrue', ['migrate'], '', { env: authEnv });
  service('tapora-gotrue', ['serve'], { env: authEnv });
  await waitFor(authReady);
  await listen(createServer(proxyAuth), 54321, '127.0.0.1');
  stage = 'disposable seeding and runtime grants';
  await run(process.execPath, ['node_modules/prisma/build/index.js','migrate','deploy'], '', { env });
  await run(process.execPath, ['--import','tsx','server/prisma/seed.ts'], '', { env: { ...env, NODE_ENV: 'development' } });
  await run('psql', sql, "CREATE ROLE tapora_runtime LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS PASSWORD '" + runtimePassword + "';", { env: pgEnv });
  await run('psql', [...sql,'-v','runtime_role=tapora_runtime','-f','infra/postgres/runtime-grants.sql'], '', { env: pgEnv });

  stage = 'HTTP startup';
  const { createApp } = await import('../../server/dist/app.js');
  const dbUrl = new URL(setup.DATABASE_URL);
  dbUrl.username = 'tapora_runtime';
  dbUrl.password = runtimePassword;
  app = createApp(readConfig({ ...env, DATABASE_URL: dbUrl.href, PORT: String(port) }));
  // Keep the existing Express and Socket.IO handlers behind the same gate.
  const originalRequest = app.server.listeners('request');
  app.server.removeAllListeners('request');
  app.server.on('request', async (req, res) => {
    const path = req.url?.split('?')[0];
    if (path === '/livez' || path === '/healthz') {
      if (path === '/healthz' && !(await authReady().catch(() => false))) {
        res.writeHead(503).end();
        return;
      }
    } else if (!admitted(req)) {
      res.setHeader('Cache-Control', 'no-store');
      if (path === '/rehearsal-access' && req.method === 'POST' && req.headers.origin === origin.origin) {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 512) { res.writeHead(413).end(); return; }
        }
        if (equal(new URLSearchParams(body).get('password'), access)) {
          res.setHeader('Set-Cookie', '__Host-tapora-rehearsal=' + cookie + '; Path=/; Secure; HttpOnly; SameSite=Lax');
          res.writeHead(303, { Location: '/' }).end();
          return;
        }
        res.writeHead(403).end('Incorrect rehearsal access code.');
      } else if (req.method === 'GET' && !path?.startsWith('/api/') && !path?.startsWith('/auth/')) {
        res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8', 'Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'" });
        res.end('<!doctype html><meta name="viewport" content="width=device-width"><title>Tapora synthetic rehearsal</title><h1>Tapora synthetic rehearsal</h1><p>Use invented sales only. Keep fiscal printing on.</p><form method="post" action="/rehearsal-access"><label>Rehearsal access code <input name="password" type="password" required></label> <button>Enter</button></form>');
      } else res.writeHead(401).end();
      return;
    } else if (path === '/api/v1/config') {
      res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type':'application/json' });
      res.end(JSON.stringify({ supabaseUrl: origin.origin, supabasePublishableKey: setup.SUPABASE_PUBLISHABLE_KEY }));
      return;
    } else if (path?.startsWith('/auth/v1/')) {
      if (['/auth/v1/token','/auth/v1/user','/auth/v1/logout'].includes(path)) proxyAuth(req, res);
      else res.writeHead(404).end();
      return;
    }
    for (const handler of originalRequest) handler.call(app.server, req, res);
  });
  const originalUpgrade = app.server.listeners('upgrade');
  app.server.removeAllListeners('upgrade');
  app.server.on('upgrade', (req, socket, head) => {
    if (!admitted(req) || req.headers.origin !== origin.origin) { socket.destroy(); return; }
    for (const handler of originalUpgrade) handler.call(app.server, req, socket, head);
  });
  await listen(app.server, port, '0.0.0.0');
  stage = 'serving';
  console.info('Synthetic rehearsal ready. Database and Auth are local and disposable.');
} catch {
  await stop(1);
}
