# Phase 3 verification and release gates

Phase 3 adds backend hardening and verification. The release preserves synthetic non-fiscal receipts, tenant and customer ownership boundaries, the original claim protocol and offline retry identity.

## Review and changes

| Area | Finding addressed |
| --- | --- |
| Ingestion and branch permissions | Active branch, terminal and membership checks hold database locks through persistence. Retries recheck permissions. Moving a register requires a new terminal UUID to preserve branch attribution |
| QR and NFC | QR rendering succeeds before rotation. PostgreSQL enforces one open handoff per receipt. Expiry and redemption use the database clock. A consumed token cannot transfer ownership |
| Family sharing and loyalty | A granted receipt read serializes with revocation. Profile registration and claims use race-safe user creation. Loyalty balance and entry results use one snapshot |
| Analytics and inventory | Sales, refunds and product reports share an authorized PostgreSQL snapshot and use exact monetary sums. Branch and catalog checks hold locks through stock adjustments |
| Operations | The runtime requires HTTPS origins and verified PostgreSQL TLS in production. Render uses a readiness marker, request IDs, structured logs and a bounded shutdown. A separate credential runs migrations |

## Automated coverage

The suite exercises the Phase 1 and Phase 2 API routes, health routes and private Socket.IO refresh against PostgreSQL 17.12 and local Supabase Auth. Telegram uses a synthetic transport. Grouped tests cover these route families:

| Route family | Verified operations |
| --- | --- |
| Phase 1 | Config, authenticated profile and terminals, ingestion, handoff and claim, wallet list and detail, merchant receipt list and platform audit |
| Business | Analytics and reports, branch and cashier management, products, inventory and movements, refunds, loyalty terms, offers, audit activity, Telegram settings and queue |
| Customer | Profile registration, receipt search, detail and PDF, categories and spending, warranty and shopping-list lifecycle, family grants, price history and comparison, loyalty, offers, paper estimates and assistant consent and context |
| Platform operations | Verified product administration, liveness and readiness across database loss, production environment validation |

Run from a seeded stack:

```sh
npm run db:generate
npm run db:migrate
npm run db:seed
npm run lint
npm run typecheck
npm run build
npm test
npm audit
npx playwright install chromium webkit
npm run test:e2e
TAPORA_E2E_WEBKIT=1 npm run test:e2e
```

The browser check uses mobile profiles and the current built UI. It covers checkout, QR and NFC pairing, wallet, PDF retrieval, merchant analytics from a browser session, and replay from the persisted agent queue after a lost acknowledgement. Playwright's Linux browser dependencies must be installed. CI installs them explicitly.

The Phase 3 PostgreSQL 16 logical restore recovered three migrations and 129 synthetic receipts, found zero mismatched receipt line totals, and ran the Chromium checkout flow under the restricted runtime role. Production recovery objectives and provider Auth recovery still need validation. [Backup runbook](backup-restore.md)

The current CI command, `npm run test:postgres`, checks Prisma migration status and drift on PostgreSQL 17.12, tests TLS hostname and CA validation, and runs application tests with the same restricted grants documented for Render. The hosted project's connection and identity checks are separate release steps. [Cloud migration runbook](deploy-render.md)

## Before handling real transactions

- Verify PostgreSQL TLS, the runtime role, hosted Auth and ingress on the approved environment. [Render release procedure](deploy-render.md)
- Restore a representative backup within the agreed recovery targets and exercise incident and rollback steps. [Backup and restore](backup-restore.md)
- Obtain the POS vendor's export contract and verify actual Android and iOS camera, NFC and checkout hardware. [Field checklist](pos-integration.md)
- Verify Antigravity's frontend branch once it is available. [API examples](antigravity-integration.md)
- Obtain merchant approvals before enabling Telegram destinations or partner feeds. Cashback and offers remain synthetic, and the assistant has no external provider. [Integration boundaries](phase2-operations.md)
