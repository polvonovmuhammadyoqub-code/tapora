# TAPORA API v1

Use the [retail pilot API](retail-pilot-api.md) for new checkout, provisioning, verified onboarding, and the AAL2 requirement on all admin endpoints. The claim endpoints below are retained for existing links.

The [Phase 2 API contract](api-phase2.md) covers business analytics, customer intelligence and receipt ingestion additions.
The [Telegram API and operations guide](telegram.md) covers customer authentication, bot access, preferences and Super Admin campaigns.

All application endpoints use the `/api/v1` prefix. JSON writes send `Content-Type: application/json` and a bearer credential. Supabase Auth issues human access tokens, which TAPORA verifies with Supabase on each authenticated request. Agents use a separate credential bound to one terminal. API responses use `Cache-Control: no-store`.

| Method and path | Access | Result |
| --- | --- | --- |
| `GET /config` | Public | Supabase URL and publishable key for sign-in |
| `GET /me` | Human | Own user ID, admin flag and merchant memberships |
| `GET /terminals` | Staff or terminal | Up to 100 visible active terminals. A terminal sees only itself |
| `POST /receipts/ingest` | Staff or terminal | `201` for a new non-fiscal receipt or `200` for an exact retry |
| `POST /staff/receipts/:receiptId/handoff` | Staff for the receipt's merchant | Five-minute QR or NFC handoff for the named receipt |
| `POST /claims` | Human | Assigns the receipt to the caller and returns its ID |
| `GET /receipts` | Human | Up to 50 owned receipts, most recent sale first |
| `GET /receipts/:receiptId` | Receipt owner | Itemized receipt, including store and sale time |
| `GET /merchants/:merchantId/receipts` | Owner or manager for the named merchant | Up to 50 most recently ingested receipts and claim status |
| `GET /admin/audit` | Platform administrator | Up to 50 recent receipt and handoff events across the pilot |

Both health routes are outside `/api/v1` and unauthenticated. `GET /livez` returns `200 {"status":"ok"}` when the process responds. `GET /healthz` returns the same response when PostgreSQL is reachable and the required schema and receipt permissions are present. Otherwise, it returns `503 {"status":"unavailable"}`. Every response carries a server-generated `X-Request-ID`.

Phase 1 response shapes are listed below. UUIDs and UTC timestamps are strings. Monetary values use integer tiyin.

| Endpoint | Response fields |
| --- | --- |
| `GET /config` | `{supabaseUrl,supabasePublishableKey}` |
| `GET /me` | `{id,isAdmin,memberships:[{merchantId,merchantName,role}]}`; role is `OWNER`, `MANAGER` or `CASHIER` |
| `GET /terminals` | Array of `{id,name,merchantId,merchantName,storeName}`, scoped by active terminal and branch and caller permissions |
| `GET /receipts` | Array of `{id,merchantName,storeName,occurredAt,currency,isFiscal,totalTiyin}` |
| `GET /receipts/:receiptId` | Receipt summary plus `items:[{position,name,quantity,unitPriceTiyin,lineTotalTiyin}]` |
| `GET /merchants/:merchantId/receipts` | Array of receipt summaries plus `externalSaleId,terminalId,isClaimed` |
| `GET /admin/audit` | Array of `{id,merchantId,merchantName,actorId,actorType,action,resourceId,createdAt}`. Actor type is `USER` or `TERMINAL`. Phase 1 actions are `RECEIPT_INGESTED`, `CLAIM_ISSUED`, and `RECEIPT_CLAIMED` |

See [Antigravity integration examples](antigravity-integration.md) for sign-in, claims, wallet refresh and downloads.

## Record a sale

Send an `Idempotency-Key` of 1–100 characters from letters, digits, dots, hyphens, underscores or colons, beginning with a letter or digit. Preserve the key on every retry. Use the same identifier rules for `externalSaleId`, the stable transaction ID from the source POS.

```json
{
  "terminalId": "b61b99e5-d721-475d-a8a6-aa984e88a003",
  "externalSaleId": "sim-001",
  "occurredAt": "2026-01-10T14:00:00.000+05:00",
  "currency": "UZS",
  "totalTiyin": 1300000,
  "items": [
    { "name": "Non bread", "quantity": 2, "unitPriceTiyin": 650000 }
  ]
}
```

- **1 UZS (soʻm) = 100 tiyin.** Send integer tiyin for `totalTiyin` and `unitPriceTiyin`. `1300000` represents 13,000 UZS. TAPORA calculates `lineTotalTiyin = quantity × unitPriceTiyin` and verifies that the sum equals `totalTiyin`.
- The pilot accepts 1–100 lines, a whole-number quantity of 1–10,000 per line, and up to 100,000,000,000 tiyin per unit price, line or receipt total. Zero prices are valid. Supply final prices as reported by the source POS.
- Use an RFC 3339 instant with milliseconds and an explicit UTC marker or offset. TAPORA accepts older offline sales and rejects dates more than five minutes ahead. PostgreSQL uses `timestamptz`. The API returns UTC and the UI shows Tashkent time.
- The server derives tenant, store and non-fiscal status. Unrecognized inputs, including fiscal and customer fields, are rejected.

The acknowledgement is `{ "receiptId": "<uuid>", "created": true, "isFiscal": false }`. A matching retry returns the same ID with `created: false`. Per terminal, reusing a key for a different normalized payload or resending a sale ID under a different key returns `409 INGEST_CONFLICT`. Reconcile using the original IDs. Line order is part of the normalized payload.

## Issue and redeem a handoff

1. Staff send `{ "channel": "QR" }` or `{ "channel": "NFC" }` to the handoff endpoint for a specific receipt. The `201` response has `channel`, `url` and `expiresAt`, plus a PNG data URL in `qrImage` for QR. A new handoff ends the previous one for that sale.
2. A customer opens `/claim#t=<token>` or `/pair#t=<token>` and signs in. A static NFC tag may open the blank `/pair` entry point. The cashier must separately supply the one-time code or link for the selected sale. The client removes the sensitive fragment and holds it in memory. Reopen the original link after a reload.
3. The customer sends `{ "channel": "QR", "token": "<token>" }` to `POST /claims` (use `NFC` for NFC). TAPORA assigns the receipt and returns `{ "receiptId": "<uuid>" }`. Read the details from `GET /receipts/:receiptId`.

Show each handoff only to the intended customer. The first authenticated human who presents it gets the receipt. The code is bound to its issued channel, and an already claimed receipt cannot receive another handoff.

## Errors and limits

Responses use `{ "error": { "code": "...", "message": "..." } }` and may include validation field paths. `401` means missing or invalid credentials, `403` means insufficient role, and `404` covers missing or inaccessible resources or invalid tokens. Expired, superseded and consumed handoffs return `410 HANDOFF_UNAVAILABLE`. Issuing a handoff for a claimed receipt returns `409 ALREADY_CLAIMED`. Bad JSON returns `400`, bodies above 64 KiB return `413`, and invalid fields return `422`.

The API allows 180 requests per IP per minute. Authenticated callers have per-actor limits of 90 ingestions, 45 handoffs and 12 claims per minute. `429` responses include a retry interval. Rate limits are in memory and scoped to the running API instance.

Socket.IO uses WebSocket. Pass `{ accessToken }` as handshake auth. `receipts:updated` carries no payload and goes to the claiming account's sockets only. A connection ages out after five minutes or at JWT expiry, whichever comes first. Clients fetch details over the authenticated API.
