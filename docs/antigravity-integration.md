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

## Record, pair and claim

```ts
// The cashier picks the authorized terminal. An agent persists this key before first send.
const key = crypto.randomUUID();
const sale = {
  terminalId,
  externalSaleId: `synthetic-${key}`,
  occurredAt: new Date().toISOString(),
  currency: 'UZS',
  paymentMethod: 'CARD',
  totalTiyin: 1300000,
  items: [{ name: 'Synthetic bread', quantity: 2, unitPriceTiyin: 650000 }],
};

const recorded = await api('/receipts/ingest', {
  method: 'POST',
  headers: { 'Idempotency-Key': key },
  body: JSON.stringify(sale),
});
const { receiptId } = await recorded.json();

const handoff = await api(`/staff/receipts/${receiptId}/handoff`, {
  method: 'POST',
  body: JSON.stringify({ channel: 'QR' }), // or NFC
});
const { url, qrImage, expiresAt } = await handoff.json();
```

Show a QR only after issuance succeeds, and clear it when rotating to a new handoff or when the timestamp passes. For `/claim#t=...` and `/pair#t=...`, hold the token in memory and remove the fragment using `history.replaceState`. Avoid Supabase redirect flows on the handoff URL unless the frontend explicitly handles return to the handoff. A bare `/pair` requires the sale-specific NFC code or link. Accept pairing links only from the canonical origin and expected path. A refresh before submission requires reopening the original link. Render a new handoff only while displaying its exact sale.

```ts
// Customer has signed in, selected the channel and confirmed saving.
const result = await api('/claims', {
  method: 'POST',
  body: JSON.stringify({ token, channel }),
});
const { receiptId: claimedId } = await result.json();
const receipt = await (await api(`/customer/receipts/${claimedId}`)).json();
const wallet = await (await api('/customer/receipts?page=1&limit=30')).json();
```

On `410`, first refresh the wallet in case the initial claim response was lost. The original owner can still read the receipt. Show an expired or already-used message if it is absent and have the cashier verify the sale. Never infer a claim from a static NFC tag. Use `receipts:updated` as an invalidation signal and re-fetch the wallet. Socket.IO requires an access token through its `auth` field and accepts WebSocket transport. Reconnect after session renewal or a server disconnect and re-fetch on reconnect. [Socket contract](api.md#errors-and-limits)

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
