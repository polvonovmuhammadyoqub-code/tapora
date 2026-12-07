# Frontend integration for Antigravity

The backend keeps the existing `/api/v1` paths. The Phase 1 and Phase 2 contracts cover request fields, response shapes, permissions, pagination and errors. Use the canonical app origin for the API and WebSocket. During local development proxy `/api` and `/socket.io` to the same Express instance. Do not expose the database, Telegram credentials, terminal keys or Supabase admin credentials in a browser build. [Phase 1 contract](api.md) · [Phase 2 contract](api-phase2.md)

## Bootstrap and authenticated requests

```ts
import { createClient } from '@supabase/supabase-js';

const configResponse = await fetch('/api/v1/config', { cache: 'no-store' });
if (!configResponse.ok) throw new Error('TAPORA initialization failed.');
const { supabaseUrl, supabasePublishableKey } = await configResponse.json();
const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: { detectSessionInUrl: false },
});

async function api(path: string, options: RequestInit = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sign in first.');
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${session.access_token}`);
  if (options.body) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api/v1${path}`, { ...options, headers, cache: 'no-store' });
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({ error: { code: 'NETWORK' } }));
    throw Object.assign(new Error(error.message ?? 'Request failed.'), {
      status: response.status, code: error.code, requestId: response.headers.get('X-Request-ID'),
    });
  }
  return response;
}
```

Use `GET /me` to discover the authenticated account, merchant memberships and role for navigation. The browser role is only a UI hint. On `401`, renew the session or show sign-in. On `429`, honor `Retry-After`. Keep access tokens, claim fragments and receipt values out of client logs and network analytics. Display private data only for the current session and clear cached views on sign-out or account change.

## Retail checkout and identity

Use the [retail pilot contract](retail-pilot-api.md) for the cashier handoff, guest receipt, access policy, onboarding and admin schemas. The example happy path is:

1. Ingest with the existing `Idempotency-Key`, then start a pairing for its exact `receiptId`.
2. Open the QR fragment or permanent NFC route, connect with the sale code, and display the browser's confirmation code.
3. Give staff a separate confirmation input and allow cancellation or retry. Poll customer status about once per second while connected.
4. After confirmation, complete, then display the wallet receipt or read the guest receipt with `credentials: "same-origin"`. Guests can download before sign-in.
5. For wallet sign-in, retain only the non-secret `/handoff/{id}/save` continuation. The HttpOnly cookie preserves the entitlement. Remove QR fragments immediately. Keep receipt data, checkout codes, auth headers and copy-to-clipboard links out of analytics and error reporting.

Use the canonical HTTPS origin for the frontend, API, cookies and WebSockets. Keep the owner-only wallet fetch and `receipts:updated` behavior. Never cache or persist a guest receipt in a service worker or browser database.

### Frontend edit boundary

Antigravity can edit presentation, copy, styles and component composition in `apps/*/src` and `packages/shared/src/theme.css`. Keep the public routes and behaviors in `GuestHandoff.tsx`, `PairingPanel.tsx`, `CashierInvitation.tsx`, `BusinessApplicationForm.tsx` and `PilotReview.tsx` wired to the existing operations. `packages/shared/src/index.ts` and `validation.ts`, the auth and transport portions of `packages/shared/src/ui.tsx`, `apps/agent/src/outbox.ts`, and `server/**` are coordinated changes. Preserve field names, permission checks, ID and money types, antifiscal language, and local storage isolation between workspaces. Follow the existing Uzbek, Russian and English locale selector.

## Reports, categories and downloads

```ts
const filters = new URLSearchParams({ period: 'week', date: '2026-06-10' });
const base = `/business/${merchantId}`;
const report = await (await api(`${base}/analytics?${filters}`)).json();
const vendorTiyin = BigInt(report.netSalesTiyin);

const categoryKey = crypto.randomUUID();
await api(`/customer/receipts/${claimedId}/category`, {
  method: 'PUT',
  headers: { 'Idempotency-Key': categoryKey },
  body: JSON.stringify({ categoryId }),
});

async function download(path: string, filename: string) {
  const response = await api(path);
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
}
```

Use `/customer/receipts/:id/pdf` for a receipt and `/business/:merchantId/reports/sales?period=week&date=2026-06-10&format=xlsx` for a spreadsheet. Feature-check downloads and use the platform's file picker or sharing sheet where supported. Use an authenticated fetch to create the file. Preserve the exact mutation key across a retry after a lost response. For filtered lists, reset to page one whenever filters change. Show stale data or permission failures without exposing cross-account draft state.

Label cashback and active offers as simulated. Price comparisons describe observed ranges, while paper savings are potential estimates. The assistant endpoint supplies opt-in aggregates and has no provider connection.
