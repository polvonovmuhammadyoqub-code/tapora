import type { RequestHandler } from 'express';

type Field = string | number | boolean | undefined;
const pathGroup = (path: string) => {
  if (path.startsWith('/api/v1/business/')) return 'business';
  if (path.startsWith('/api/v1/customer/')) return 'customer';
  if (path.startsWith('/api/v1/admin/')) return 'admin';
  if (path.startsWith('/api/')) return 'api';
  if (path === '/healthz' || path === '/livez') return 'health';
  return 'web';
};

export function log(level: 'info' | 'warn' | 'error', event: string, fields: Record<string, Field> = {}) {
  console[level](JSON.stringify({ time: new Date().toISOString(), level, event, ...fields }));
}

export function logRequests(): RequestHandler {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    const group = pathGroup(req.path);
    const record = (outcome: 'completed' | 'aborted') => {
      if (group === 'health' && res.statusCode < 400 && outcome === 'completed') return;
      const status = outcome === 'aborted' ? 0 : res.statusCode;
      log(status >= 500 ? 'error' : outcome === 'aborted' || status >= 400 ? 'warn' : 'info', 'request', {
        requestId: String(res.get('X-Request-ID')),
        group, method: req.method, outcome, status,
        durationMs: Number((process.hrtime.bigint() - start) / 1_000_000n),
      });
    };
    res.once('finish', () => record('completed'));
    res.once('close', () => { if (!res.writableFinished) record('aborted'); });
    next();
  };
}
