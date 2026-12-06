# TAPORA

TAPORA is a working foundation for a digital receipt pilot in Uzbekistan. A simulated POS records a test sale, a cashier issues a one-time QR or NFC pairing link for it, and a signed-in customer saves an itemized receipt. Every TAPORA receipt in this release is a **non-fiscal copy**. The merchant's fiscal POS continues to issue the original fiscal receipt.

## Run locally

Use Node.js 24.22.3 (`.nvmrc`), npm and Docker with Compose v2. The Docker stack runs PostgreSQL 17.12 and Supabase Auth (GoTrue) locally. A hosted account is unnecessary for local work.

```sh
npm ci
npm run local:env
docker compose up -d --wait
npm run db:generate
npm run db:migrate
npm run db:seed
npm run build
npm start
```

Open [localhost:3000](http://localhost:3000). Compose binds PostgreSQL to loopback port 54329 and the local Auth gateway to loopback port 54321. `npm run local:env` generates unique development credentials in a local `.env` and preserves any existing file. Use the `LOCAL_DEMO_PASSWORD` value from that file for seeded sign-ins. `LOCAL_TERMINAL_KEY` is the credential for the synthetic Chorsu terminal.

| Workspace | Route | Synthetic account | What to try |
| --- | --- | --- | --- |
| Customer | `/` | `customer@tapora.test` or `customer2@tapora.test` | View and claim receipts |
| Cashier | `/cashier/` | `cashier@tapora.test` | Record a simulated sale and issue a QR or NFC pairing |
| Merchant | `/merchant/` | `owner@tapora.test` or `manager@tapora.test` | View the authorized merchant's recent receipts |
| Admin | `/admin/` | `admin@tapora.test` | Inspect platform audit events |
| Agent | `/agent/` | `LOCAL_TERMINAL_KEY` | Queue a simulated sale, then sync it |

To try the handoff on one computer, record a sale in the cashier workspace, select **Generate QR**, and open the claim link in the same browser. Sign in to the customer workspace and select **Save receipt**. For NFC, create a pairing link for a different sale and open it directly or paste it on `/pair`. The static pairing page requires the one-time link or code for that sale.

For live edits, start the backend with `npm run dev` and a frontend with `npm run dev -w @tapora/customer` (or another workspace name). Vite's dev ports are 5173–5177 for customer, cashier, merchant, admin and agent. Keep the built app available on the configured `APP_ORIGIN` to open handoff links. To stop the local database and Auth containers while keeping their data, run `docker compose down`.

The PostgreSQL 17 stack uses the separate `tapora-pg17-data` volume. For data from a PostgreSQL 16 volume, export it using the old server and restore the logical backup into PostgreSQL 17. Keep the old volume until the restore checks pass. [Backup and restore](docs/backup-restore.md)

## Verify

```sh
npm run lint
npm run typecheck
npm run build
npm test
npx playwright install chromium webkit
npm run test:e2e
TAPORA_E2E_WEBKIT=1 npm run test:e2e
```

The integration tests run against the migrated and seeded local Compose stack with real PostgreSQL transactions and Supabase password sign-in. They create synthetic receipts. GitHub Actions uses `npm run test:postgres` on a fresh PostgreSQL 17.12 stack. It applies the Prisma migrations using verified TLS, checks for drift, then runs the automated and Chromium/WebKit suites with a restricted runtime database login. The command is for the synthetic Compose stack and creates a temporary database, restricted roles and test CA. For a local machine with Chromium only, use `TAPORA_CHROMIUM_PATH=/usr/bin/chromium npm run test:postgres -- --chromium-only` after building. Install both Playwright browsers to run the full suite locally.

## Phase 2 backend

[API contracts for Antigravity](docs/api-phase2.md) cover business reporting, catalog and inventory, refunds, and customer intelligence routes. [Phase 2 operations](docs/phase2-operations.md) describes optional Telegram configuration and the assistant privacy boundary.

[Customer Telegram authentication and notifications](docs/telegram.md) covers OTP sign-in, wallet synchronization, bot settings, Super Admin broadcasts and the approved rollout procedure.

## Pilot verification

[Verification and release gates](docs/pilot-verification.md) links the endpoint checks, Render release steps, backup rehearsal, and POS hardware acceptance checklist. [Antigravity examples](docs/antigravity-integration.md) show auth, receipts, analytics and downloads.

## Repository and deployment

- `apps/` contains the five Vite/React workspaces. Express serves their builds on one origin.
- `server/` contains the Express and Socket.IO API, Prisma schema, migrations, seed and integration tests.
- `packages/shared/` contains the contracts, input validation, simulator and common UI.
- [API contract](docs/api.md), [architecture](docs/architecture.md), [offline ingestion](docs/offline-ingestion.md), and [Render setup](docs/deploy-render.md) describe the operating assumptions and pilot limits.

The Render Blueprint is a deployment template for a single web service with a separately supplied PostgreSQL database and Supabase Auth project. Pilot launch still requires validation with real fiscal POS software, checkout and NFC hardware, connectivity, account operations, and local data handling requirements.
