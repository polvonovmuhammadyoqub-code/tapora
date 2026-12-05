import type { PrismaClient } from './generated/prisma/client.js';
import { log } from './logging.js';
import { lookup } from 'node:dns/promises';
import { createConnection } from 'node:net';
import { existsSync } from 'node:fs';

const minimumSchema = '20261203020000';
let lastReadinessFailure: string | null | undefined;

function classifyReadinessError(error: unknown) {
  // Never log error messages, connection strings or driver metadata.
  const { code, errorCode, meta } = (error ?? {}) as {
    code?: string;
    errorCode?: string;
    meta?: { code?: string; driverAdapterError?: { cause?: { kind?: string; originalCode?: string } } };
  };
  const driver = meta?.driverAdapterError?.cause;
  const codes = [code, errorCode, meta?.code, driver?.originalCode, driver?.kind];
  if (codes.some((value) => value && [
    'P1011', 'TlsConnectionError', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID',
    'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  ].includes(value))) return 'database_tls';
  if (codes.some((value) => value && ['P1000', '28P01', '28000', 'AuthenticationFailed'].includes(value))) {
    return 'database_authentication';
  }
  if (codes.some((value) => value && ['P1010', '42501', 'DatabaseAccessDenied'].includes(value))) {
    return 'database_permissions';
  }
  if (codes.some((value) => value && ['P2021', '42P01', 'TableDoesNotExist'].includes(value))) {
    return 'database_schema_missing';
  }
  if (codes.some((value) => value && [
    'P1001', 'P1002', 'P1017', 'P2024', 'P2028', '57014', 'ENOTFOUND', 'EAI_AGAIN',
    'ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'DatabaseNotReachable',
  ].includes(value))) return 'database_connection';
  if (code === 'ENOENT') return 'database_local_file_missing';
  return 'database_check_failed';
}

function safeDriverCode(error: unknown) {
  const { code, errorCode, meta } = (error ?? {}) as {
    code?: string;
    errorCode?: string;
    meta?: { code?: string; driverAdapterError?: { cause?: { kind?: string; originalCode?: string } } };
  };
  const recognized = [
    'P1000', 'P1001', 'P1002', 'P1010', 'P1011', 'P1017', 'P2021', 'P2024', 'P2028',
    '28P01', '28000', '42501', '42P01', '57014', 'ENOENT', 'ENOTFOUND', 'EAI_AGAIN',
    'ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'DatabaseNotReachable',
    'TlsConnectionError', 'AuthenticationFailed',
  ];
  return [code, errorCode, meta?.code, meta?.driverAdapterError?.cause?.originalCode,
    meta?.driverAdapterError?.cause?.kind].find((value) => value && recognized.includes(value)) || 'unclassified';
}

async function probePrismaConnection(db: PrismaClient) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      db.$queryRaw`SELECT 1 AS ready`,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('diagnostic_probe_timeout')), 5000);
      }),
    ]);
    log('info', 'readiness_prisma_probe', { result: 'simple_query_ok' });
  } catch (error) {
    const result = error instanceof Error && error.message === 'diagnostic_probe_timeout'
      ? 'query_timeout' : safeDriverCode(error);
    log('warn', 'readiness_prisma_probe', { result });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function probeRuntimeTransport() {
  // Diagnostic probe only: no authentication, queries, credentials or hostnames logged.
  try {
    const connectionUrl = process.env.DATABASE_URL;
    if (!connectionUrl) return;
    const url = new URL(connectionUrl);
    const host = url.hostname;
    const port = Number(url.port || 5432);
    const caPath = url.searchParams.get('sslrootcert');
    log('info', 'readiness_connection_target', {
      target: host.endsWith('.pooler.supabase.com') ? 'supabase_pooler' : host.endsWith('.supabase.co') ? 'supabase_direct' : 'other',
      sessionPort: port === 5432,
      caFilePresent: Boolean(caPath && existsSync(caPath)),
    });
    try {
      await lookup(host);
    } catch {
      log('warn', 'readiness_transport_probe', { result: 'dns_failed' });
      return;
    }
    const result = await new Promise<string>((resolve) => {
      const socket = createConnection({ host, port });
      let settled = false;
      const finish = (value: string) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve(value);
      };
      socket.setTimeout(2500, () => finish('tcp_timeout'));
      socket.once('connect', () => finish('tcp_reachable'));
      socket.once('error', (error: NodeJS.ErrnoException) => finish(
        error.code === 'ECONNREFUSED' ? 'tcp_refused' : error.code === 'ETIMEDOUT' ? 'tcp_timeout' : 'tcp_error'
      ));
    });
    log(result === 'tcp_reachable' ? 'info' : 'warn', 'readiness_transport_probe', { result });
  } catch {
    log('warn', 'readiness_transport_probe', { result: 'probe_unavailable' });
  }
}

function reportReadiness(failure: string | null, db?: PrismaClient) {
  if (process.env.NODE_ENV !== 'production' || failure === lastReadinessFailure) return;
  lastReadinessFailure = failure;
  if (failure) {
    log('warn', 'readiness_failed', { reason: failure });
    if (failure === 'database_connection') {
      void probeRuntimeTransport();
      if (db) void probePrismaConnection(db);
    }
  }
  else log('info', 'readiness_recovered');
}

export async function isReady(db: PrismaClient) {
  try {
    const [row] = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '1s'`;
      return tx.$queryRaw<Array<{ version: string; readable: boolean }>>`
        SELECT version, has_table_privilege(current_user, '"tapora"."Receipt"', 'SELECT') AS readable
        FROM "tapora"."PilotReadiness"
      `;
    }, { maxWait: 750, timeout: 2_000 });
    const failure = !row || !/^\d{14}_/.test(row.version) || row.version.slice(0, 14) < minimumSchema
      ? 'schema_version'
      : !row.readable ? 'receipt_permissions' : null;
    reportReadiness(failure);
    return failure === null;
  } catch (error) {
    reportReadiness(classifyReadinessError(error), db);
    if (process.env.NODE_ENV === 'production') {
      const code = safeDriverCode(error);
      if (code !== 'unclassified') log('warn', 'readiness_driver_code', { code });
    }
    return false;
  }
}
