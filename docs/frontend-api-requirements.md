# TAPORA Frontend API Integration Status

This document tracks the integration status between TAPORA's frontend workspaces (`apps/*`) and the backend API (`/api/v1`).

## 1. Integrated Phase 1, Phase 2 & Phase 3 Endpoints

All core and advanced backend endpoints documented in [api.md](./api.md), [api-phase2.md](./api-phase2.md), and [antigravity-integration.md](./antigravity-integration.md) are live and integrated:

### Customer B2C (`apps/customer`)
- **Wallet, Search & Pagination**: `GET /api/v1/customer/receipts` (`q`, `from`, `to`, `categoryId`, `paymentMethod`, `page`, `limit`), real-time invalidation via Socket.IO `receipts:updated`.
- **Itemized Detail & Archival PDF**: `GET /api/v1/customer/receipts/:id`, `GET /api/v1/customer/receipts/:id/pdf` (authenticated blob download).
- **Spending & Categories**: `GET /api/v1/customer/spending`, `GET / POST /api/v1/customer/categories`, `PUT /api/v1/customer/receipts/:id/category`.
- **Warranties**: `GET / POST / PATCH / DELETE /api/v1/customer/warranties`.
- **Shopping Lists**: `GET / POST / PATCH / DELETE /api/v1/customer/shopping-lists` and `/items`.
- **Family Wallet & Consent**: `POST /api/v1/customer/profile`, `GET / POST / DELETE /api/v1/customer/family-shares`, `POST .../decision`, `GET .../receipt`.
- **Price History & GTIN Comparables**: `GET /api/v1/customer/price-history`, `GET /api/v1/customer/comparables`, `GET /api/v1/customer/comparables/:id/prices`.
- **Simulated Loyalty & Pilot Offers**: `GET /api/v1/customer/loyalty`, `POST /api/v1/customer/loyalty/receipts/:id/accrual`, `GET /api/v1/customer/offers` (explicitly badged `simulated: true`).
- **Ecological Estimate**: `GET /api/v1/customer/paper-savings`.
- **Privacy-Preserving Assistant Boundary**: `GET / PUT /api/v1/customer/assistant/consent`, `GET /api/v1/customer/assistant/context` (`providerConnected: false`).

### Merchant B2B (`apps/merchant`)
- **Analytics & Server Exports**: `GET /api/v1/business/:merchantId/analytics` (`day|week|month|year`, branch & cashier filters, payment method breakdown, top products), `GET /api/v1/business/:merchantId/reports/sales` (`pdf` and `xlsx` downloads).
- **Branches & Cashiers**: `GET / POST / PATCH /api/v1/business/:merchantId/branches`, `GET / PUT / DELETE /api/v1/business/:merchantId/cashiers`.
- **Catalog & Inventory**: `GET / POST / PATCH /api/v1/business/:merchantId/products`, `GET /api/v1/business/:merchantId/inventory`, `GET / POST /api/v1/business/:merchantId/inventory/movements`.
- **Refund Bookkeeping**: `GET / POST /api/v1/business/:merchantId/refunds`.
- **Simulated Loyalty & Offers**: `GET / PUT /api/v1/business/:merchantId/loyalty/program`, `GET / POST / PATCH /api/v1/business/:merchantId/offers`.
- **Telegram Reporting & Activity**: `GET / PUT /api/v1/business/:merchantId/telegram/settings`, `GET / POST /api/v1/business/:merchantId/telegram/deliveries`, `GET /api/v1/business/:merchantId/activity`.

### Cashier POS, Admin & Agent (`apps/cashier`, `apps/admin`, `apps/agent`)
- **Cashier POS**: `GET /api/v1/terminals`, `POST /api/v1/receipts/ingest` (with `paymentMethod` and optional `productId` + idempotent retry + IndexedDB offline fallback), `POST /api/v1/staff/receipts/:receiptId/handoff` (QR & NFC).
- **Super Admin**: `GET /api/v1/admin/audit`, `POST /api/v1/admin/advanced/comparables`, `PUT /api/v1/admin/advanced/products/:id/comparable`.
- **POS Agent**: `GET /api/v1/terminals`, `POST /api/v1/receipts/ingest` with durable IndexedDB outbox.

---

## 2. External Integrations Intentionally Deferred (Post-Pilot)

Per [phase2-operations.md](./phase2-operations.md) and [pos-integration.md](./pos-integration.md), the following external capabilities are **not** simulated or bypassed on the frontend and remain clearly labeled:

1. **Fiscal POS & Soliq Integration**: Automated ingestion from iiko, Poster, 1C, or R-Keeper and fiscal QR verification require vendor adapter agreements.
2. **Live Payment Acquiring & Real Cashback Settlement**: Cashback balances/accruals and partner offers are strictly simulated (`simulated: true`); real UZS payouts/acquiring require bank/payment-provider integration.
3. **External AI LLM Provider**: `assistant/consent` and `assistant/context` enforce `providerConnected: false` and never transmit user receipts to an external LLM.
4. **Live Store Shelf Pricing & Physical Stock Sync**: GTIN comparisons represent historical 30-day pilot receipt observations (`minimumReceipts: 3`).
5. **Operator Provisioning**: Global merchant/user/terminal onboarding and Telegram bot chat bindings (`TAPORA_TELEGRAM_BOT_TOKEN`, `TAPORA_TELEGRAM_CHAT_BINDINGS`) remain operator-controlled.
