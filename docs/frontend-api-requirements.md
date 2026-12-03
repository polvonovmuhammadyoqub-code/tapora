# TAPORA Frontend API Requirements (Post-Pilot v1)

This document specifies the backend endpoints, request/response schemas, and authorization rules required to graduate TAPORA's frontend features from **Pilot v1 (local preview / read-only derived analytics)** to full server-backed production functionality.

All proposed endpoints follow TAPORA v1 conventions in [docs/api.md](./api.md) and [docs/architecture.md](./architecture.md):

- **Prefix**: `/api/v1`
- **Money**: Integer **tiyin** (`1 UZS = 100 tiyin`). Never use floating-point amounts.
- **Timestamps**: RFC 3339 with milliseconds (`timestamptz` stored in UTC, rendered in `Asia/Tashkent`).
- **Tenant Isolation**: Every merchant-scoped route verifies `StaffMembership` on the server (`404` for non-members, `403` for insufficient role).
- **Fiscal Boundary**: Every receipt and analytics projection remains strictly non-fiscal (`isFiscal: false`) unless synced from an approved vendor fiscal POS adapter with verified fiscal identifiers. TAPORA never simulates real card payments, real cashback settlement, or Soliq fiscal submissions.
- **Error Envelope**: `{ "error": { "code": "...", "message": "...", "fields"?: string[] } }`.

---

## 1. Currently Live Endpoints Used by the Frontend

The frontend currently uses all real v1 endpoints without hardcoded replacements:

| Endpoint | Workspace(s) | Live Usage |
| --- | --- | --- |
| `GET /api/v1/config` | All | Supabase Auth initialization |
| `GET /api/v1/me` | Customer, Merchant, Admin | Identity, `isAdmin`, `memberships` |
| `GET /api/v1/terminals` | Cashier, Merchant, Agent | Active terminals & store names |
| `POST /api/v1/receipts/ingest` | Cashier, Agent | Idempotent non-fiscal receipt creation |
| `POST /api/v1/staff/receipts/:receiptId/handoff` | Cashier | 5-minute QR & NFC one-time claim links |
| `POST /api/v1/claims` | Customer | Secure one-time token redemption |
| `GET /api/v1/receipts` | Customer | Owned receipt list (up to 50), live-refreshed via Socket.IO `receipts:updated` |
| `GET /api/v1/receipts/:receiptId` | Customer | Itemized receipt detail, PDF export, price comparison |
| `GET /api/v1/merchants/:merchantId/receipts` | Merchant | Recent merchant receipts & claim status (up to 50) |
| `GET /api/v1/admin/audit` | Admin | Platform audit stream (up to 50) |

---

## 2. Customer Application (B2C) Requirements

### 2.1 Receipt Search, Pagination & Item Hydration
- **Current Pilot State**: Client-side filtering across up to 50 receipts returned by `GET /receipts`, with throttled client hydration of `/receipts/:receiptId` for item search and price history.
- **Required Endpoint**:
  - `GET /api/v1/receipts?q=&merchantId=&from=&to=&minTiyin=&maxTiyin=&includeItems=true&cursor=&limit=50`
  - **Response**: `{ items: ReceiptSummary[] | ReceiptDetail[], nextCursor: string | null, totalCount: number }`

### 2.2 Server-Side Archival PDF Export
- **Current Pilot State**: Genuine `.pdf` binary generated client-side from `ReceiptDetail` with `Non-fiscal` marking.
- **Required Endpoint**:
  - `GET /api/v1/receipts/:receiptId/pdf?lang=uz|ru|en`
  - **Access**: Receipt owner (`claimedById === actor.id`).
  - **Response**: `application/pdf` with `Content-Disposition: attachment`.

### 2.3 Spending Analytics & Category Classification
- **Current Pilot State**: Computed client-side from real owned receipts and heuristic item/merchant keyword matching.
- **Required Endpoint**:
  - `GET /api/v1/analytics/customer/summary?period=week|month|year&tz=Asia/Tashkent`
  - **Response**:
    ```json
    {
      "period": "month",
      "totalSpentTiyin": 45000000,
      "receiptCount": 14,
      "averageReceiptTiyin": 3214285,
      "byCategory": [{ "category": "GROCERIES", "totalTiyin": 28000000, "count": 9 }],
      "series": [{ "bucket": "2026-12-01", "totalTiyin": 3800000, "count": 1 }]
    }
    ```

### 2.4 Warranty Tracker
- **Current Pilot State**: Local device storage (`localStorage` scoped by user ID) attached to real claimed receipts.
- **Required Endpoints**:
  - `GET /api/v1/warranties`
  - `POST /api/v1/warranties` — `{ receiptId, itemPosition?, productName, warrantyMonths, expiresAt, notes? }`
  - `PATCH /api/v1/warranties/:warrantyId` / `DELETE /api/v1/warranties/:warrantyId`
  - **Authorization**: Caller must own `receiptId`.

### 2.5 Cashback & Loyalty Rewards
- **Current Pilot State**: Labeled unavailable / integration pending. No fake cashback balances or payouts are simulated.
- **Required Endpoints**:
  - `GET /api/v1/loyalty/accounts` — Verified merchant loyalty memberships and point/tiyin balances.
  - `GET /api/v1/loyalty/ledger?cursor=` — Immutable earn/redeem ledger entries backed by claimed receipts and merchant program rules.
  - `POST /api/v1/loyalty/redeem` — Requires merchant-signed redemption token and POS confirmation.

### 2.6 Product Price History & Comparison
- **Current Pilot State**: Real cross-receipt unit price comparison computed over the customer's own claimed `ReceiptDetail` records.
- **Required Endpoint**:
  - `GET /api/v1/prices/history?query=&storeId=&from=`
  - **Response**: `{ skuName: string, observations: Array<{ merchantName: string, storeName: string, unitPriceTiyin: number, occurredAt: string }> }`

### 2.7 Shopping Lists (Cloud Sync)
- **Current Pilot State**: Local device persistence (`localStorage` scoped by user ID) with price estimates from real past receipts.
- **Required Endpoints**:
  - `GET /api/v1/shopping-lists`
  - `POST /api/v1/shopping-lists` — `{ title, items: Array<{ name, quantity, estimatedUnitPriceTiyin? }> }`
  - `PATCH /api/v1/shopping-lists/:listId` & `DELETE /api/v1/shopping-lists/:listId`

### 2.8 Family Wallet
- **Current Pilot State**: Labeled API integration pending.
- **Required Endpoints**:
  - `GET /api/v1/family-wallet` — Group members, roles (`ADMIN` | `MEMBER`), and shared receipt visibility rules.
  - `POST /api/v1/family-wallet/invites` — `{ email, role }` (consent-based; members only share receipts they explicitly opt in or tag as shared).
  - `POST /api/v1/family-wallet/receipts/:receiptId/share` & `DELETE .../share`

### 2.9 Partner Offers
- **Current Pilot State**: Labeled pilot preview / API integration pending.
- **Required Endpoints**:
  - `GET /api/v1/offers?city=tashkent`
  - `POST /api/v1/offers/:offerId/activate`

### 2.10 AI Assistant (Customer)
- **Current Pilot State**: Local deterministic receipt Q&A over the caller's real loaded receipts; cloud LLM chat is labeled pending.
- **Required Endpoint**:
  - `POST /api/v1/assistant/query` — `{ prompt: string, locale: 'uz' | 'ru' | 'en' }`
  - **Security**: Strictly scoped to `claimedById = actor.id`; never exposes other users' or merchants' data.

### 2.11 User Preferences
- **Current Pilot State**: Stored in `localStorage` (`tapora-lang`, `tapora-theme`, `tapora-prefs:<userId>`).
- **Required Endpoint**:
  - `GET /api/v1/me/preferences` & `PATCH /api/v1/me/preferences` — `{ locale: 'uz' | 'ru' | 'en', theme: 'light' | 'dark' | 'system', ecoGoalReceipts?: number }`

---

## 3. Merchant Dashboard (B2B) Requirements

### 3.1 Payment Method & Cashier Attribution on Ingestion
- **Current Pilot State**: `POST /api/v1/receipts/ingest` uses `z.strictObject` and rejects unrecognized fields; Cash/Card split and Cashier attribution are labeled pending.
- **Required Schema Extension (`ReceiptInput` + `Receipt` model)**:
  - Optional `paymentMethod`: `'CASH' | 'UZCARD' | 'HUMO' | 'VISA' | 'MASTERCARD' | 'MIXED'`
  - Optional `paymentBreakdown`: `Array<{ method: PaymentMethod, amountTiyin: number }>` (sum must equal `totalTiyin`)
  - Optional `cashierUserId` (derived from `actor.id` when `actor.type === 'USER'`)

### 3.2 Merchant Analytics & Time-Series
- **Current Pilot State**: Real KPIs, daily/weekly/monthly/yearly charts, and claim conversion computed from up to 50 receipts via `GET /merchants/:merchantId/receipts`.
- **Required Endpoints**:
  - `GET /api/v1/merchants/:merchantId/analytics?period=day|week|month|year&storeId=` (Owner/Manager)
    - Returns full-period revenue (`totalTiyin`), `receiptCount`, `claimedCount`, `averageReceiptTiyin`, `paymentSplit`, and bucketed `series`.
  - `GET /api/v1/merchants/:merchantId/analytics/top-products?period=month&limit=20` (Owner/Manager)
    - Aggregates `ReceiptItem` across merchant receipts (quantity sold, revenue in tiyin, growth delta).

### 3.3 Full Server-Side Exports (Excel & PDF)
- **Current Pilot State**: Real CSV (Excel-compatible UTF-8 BOM `.csv`) and `.pdf` exported client-side from loaded merchant receipts.
- **Required Endpoint**:
  - `GET /api/v1/merchants/:merchantId/reports/export?format=xlsx|csv|pdf&from=&to=` (Owner/Manager)

### 3.4 Store, Branch, Terminal & Cashier Management
- **Current Pilot State**: Active stores and terminals are read from `GET /api/v1/terminals`; creation/rotation is operator-provisioned.
- **Required Endpoints**:
  - `GET /api/v1/merchants/:merchantId/stores` / `POST` / `PATCH /:storeId`
  - `POST /api/v1/merchants/:merchantId/terminals` / `PATCH /:terminalId` / `POST /:terminalId/rotate-key` (returns one-time `tpr_...` key once, stores SHA-256 digest only)
  - `GET /api/v1/merchants/:merchantId/staff` / `POST` / `PATCH /:userId` / `DELETE /:userId` (Owner only for role grants)

### 3.5 Inventory & Catalog Management
- **Current Pilot State**: Labeled API integration pending.
- **Required Endpoints**:
  - `GET / POST / PATCH /api/v1/merchants/:merchantId/inventory` — `{ sku, barcode?, name, category, unitPriceTiyin, stockQty, reorderThreshold }`

### 3.6 Refund Management
- **Current Pilot State**: Labeled API integration pending. TAPORA must never execute or simulate real payment refunds; refunds originate from the merchant's fiscal POS.
- **Required Endpoints**:
  - `GET /api/v1/merchants/:merchantId/refunds`
  - `POST /api/v1/merchants/:merchantId/refunds` — `{ originalReceiptId, externalRefundId, reason, refundedTiyin, items }` (Owner/Manager, idempotent)

### 3.7 Loyalty Program, Telegram Reporting, AI Analytics & Integrations
- **Required Endpoints**:
  - `GET / PUT /api/v1/merchants/:merchantId/loyalty` — Configure points/cashback earn rate in basis points, eligible stores, expiry.
  - `GET / PUT /api/v1/merchants/:merchantId/integrations/telegram` & `POST .../test` — Store encrypted bot/chat target, daily digest schedule (Asia/Tashkent), threshold alerts.
  - `POST /api/v1/merchants/:merchantId/analytics/ai` — Server-side anomaly detection, peak-hour staffing tips, SKU bundling suggestions.
  - `GET / PUT /api/v1/merchants/:merchantId/integrations` — Fiscal POS adapter status (Soliq / iiko / Poster / 1C / R-Keeper), webhook endpoints, secret rotation.

---

## 4. Cashier Workspace Requirements

- **Current Pilot State**: Cashier builds a custom cart or loads a simulated sale, ingests via `POST /receipts/ingest`, and issues QR/NFC handoffs via `POST /staff/receipts/:id/handoff`. Session history is kept in browser state because `CASHIER` role receives `403` on `/merchants/:id/receipts`.
- **Required Endpoints**:
  - `GET /api/v1/merchants/:merchantId/catalog?q=` — Active SKUs for quick POS lookup (accessible to `CASHIER`).
  - `GET /api/v1/staff/terminals/:terminalId/receipts?limit=25` — Recent receipts for the cashier's assigned terminal (without exposing customer identity; `isClaimed` boolean only).

---

## 5. Super Admin Requirements

- **Current Pilot State**: Real audit log via `GET /api/v1/admin/audit` (latest 50 events) and derived platform counts.
- **Required Endpoints** (all require `User.isAdmin === true`):
  - `GET /api/v1/admin/stats` — Total merchants, stores, active terminals, users, 24h/30d ingestion & claim counts.
  - `GET /api/v1/admin/audit?action=&merchantId=&actorType=&cursor=&limit=50` — Filtered & paginated audit log.
  - `GET / POST / PATCH /api/v1/admin/merchants` & `/admin/merchants/:id/status`
  - `GET / PATCH /api/v1/admin/users` (manage `isAdmin`, inspect memberships without exposing private receipt contents)
  - `GET / POST / PATCH /api/v1/admin/terminals` (activate/deactivate terminals, trigger key rotation)
  - `GET / POST / PATCH /api/v1/admin/subscriptions` (merchant SaaS plan tiers, billing status, terminal quotas)
  - `GET / PUT /api/v1/admin/settings` (pilot feature flags, handoff TTL, rate-limit thresholds)
