# Controlled retail pilot release

Tapora provides a non-fiscal digital copy. Keep producing and handing out the original fiscal receipt using the approved POS. Tapora does not submit to Soliq or replace the merchant's fiscal workflow.

## Before approving release

- Confirm the selected commit's CI passed PostgreSQL 17.12 migration, drift, restricted runtime role, Chromium and WebKit checks. Confirm that all four current migration names and checksums match the deployed ledger. The two added migrations are `20261206000000_retail_handoffs` and `20261206010000_retail_onboarding`.
- Take a verified backup according to the [backup and restore runbook](backup-restore.md). Keep the existing Render deployment and a copy of its release SHA available. Limit the initial rollout to named merchants, branches, tills and staff.
- Use the existing Supabase project and existing Render service. Verify the exact existing Auth and Telegram configuration, and set up the account used for Super Admin review. An operator verifies the admin email and enrolls a TOTP factor through Supabase Auth `mfa.enroll({factorType:"totp"})` followed by `mfa.challengeAndVerify` on a trusted private client. Keep the enrollment secret private. Verify AAL2 and have the owner provision that exact Supabase UUID as `tapora."User"."isAdmin" = true` with the trusted migration identity. The runtime role and admin UI cannot assign Super Admin.
- If using email sign-up, permit the canonical `/merchant/`, `/cashier/`, and `/handoff/*/save` Supabase return paths on the production HTTPS origin, and require verified email. Where email self-registration is disabled, provision the named email identity through the existing operator process. After email verification or a new browser tab, cashiers can reopen the original invitation. The invitation itself grants only the named branch and email.
- Keep the running Telegram bot, OAuth provider and webhook settings. Never substitute the local synthetic auth or bot configuration. Retain operator-approved delivery preferences and the existing worker scheduling. No additional service or paid SMS is required.

## Approved production operation only

The historical GitHub production workflow is pinned to the previous Telegram migration release. Use the current reviewed commit from a trusted release runner for this pilot. Verify both TLS legs using the same [TLS procedure](deploy-render.md#prepare-supabase-postgresql-17) and existing migration/runtime login separation. Configure the protected `tapora_migration` and `tapora_runtime` libpq service profiles with the approved CA, `sslmode=verify-full` and the existing session pooler port. Supply `MIGRATION_DATABASE_URL` from the runner's secret store with the existing strict Prisma TLS options. Keep automatic Render deployment disabled.

Run the read-only preflight on the explicitly approved commit. Confirm the expected four applied migrations and the two named pending migrations. Abort on unexpected history or TLS output.

```sh
git rev-parse HEAD
npm ci
psql 'service=tapora_migration' -XwqAt -v ON_ERROR_STOP=1 -f infra/postgres/verify-production-connection.sql
psql 'service=tapora_migration' -XwqAt -v ON_ERROR_STOP=1 -c \
  'SELECT migration_name, checksum FROM tapora."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name'
sha256sum server/prisma/migrations/*/migration.sql
npm exec -- prisma migrate status
```

The connection probe must show the expected migration login, PostgreSQL 17, and TLS v1.2 or v1.3 on the database-side connection. Prisma status exits nonzero while the expected migrations are pending.

After explicit release approval and the preflight, run the exact same checkout's reviewed migrations and grants. The old app can stay running during this additive change. Confirm runtime readiness with the new build before starting sales on the new checkout UI.

```sh
npm run db:migrate
npm exec -- prisma migrate status
npm exec -- prisma migrate diff --from-config-datasource --to-schema server/prisma/schema.prisma --exit-code
psql 'service=tapora_migration' -Xwq -v ON_ERROR_STOP=1 -v runtime_role=tapora_runtime -f infra/postgres/runtime-grants.sql
psql 'service=tapora_migration' -Xwq -v ON_ERROR_STOP=1 -f infra/postgres/verify-retail-migration.sql
psql 'service=tapora_runtime' -XwqAt -v ON_ERROR_STOP=1 -f infra/postgres/verify-production-connection.sql
```

In the existing Render service, manually deploy the approved SHA using the existing build, start and health commands. Keep the runtime TLS URI and existing Telegram secrets in Render. Confirm the deployment SHA and HTTPS responses from `/livez` and `/healthz`. Check Auth with an operator-approved test identity and confirm the admin rejects the password-only session and works at AAL2.

## Hardware and live smoke tests

1. Use the terminal's `publicId` to program a single standard HTTPS NDEF URI record on its NTAG213, using `https://tapora-pilot.onrender.com/tap/{terminalPublicId}`. Read the URL back, confirm both iOS and Android open it, and lock the tag only after verifying its assignment. Record the store, lane and terminal inventory assignment.
2. At the till, record a non-fiscal pilot copy and start a pairing. Tap the tag, enter the cashier's sale code, read the device's eight-digit code back in person, and confirm. Open the same tag before the next sale and confirm no receipt is shown. Repeat across two consecutive sales, including two customers connecting concurrently and two terminals operating at the same time. Test QR fallback, cancellation, expiry, stale codes, and a lost network acknowledgement. Preserve the POS event ID and idempotency key on retries.
3. Test guest PDF first, then optional wallet save through email and Telegram. Check receipt ownership from another account. With a permitted production test chat, verify receipt opt-in, genuine Telegram OTP, delivery, private PDF, and notice status. Synthetic tests cover only the mocked Telegram transport.
4. On the warm production service, collect both checkout-confirmation-to-visible and QR-to-connected timings on representative iOS and Android devices and networks. Record sample size, median and tail latency, including separate cold-start measurements. Compare with the one-to-three-second target. Record real fiscal receipt handling separately.

## Rollback

Pause pilot checkout handoffs and staff provisioning if a release issue affects authorization or receipt integrity. Keep existing POS sales and mandated fiscal receipts running. Preserve the database, ownership records and append-only audit logs. Prefer a reviewed forward fix. If service restoration requires a Render rollback to the previous known-good SHA, leave the two additive migrations in place and stop using the new pilot lanes and admin operations while older code is running. The previous application does not enforce the new pairing, suspension or MFA policies. Use only the previous approved workflow during that rollback and ensure affected accounts and lanes cannot use it. Never roll database history backward or drop receipt tables as an application rollback. Follow the [restore procedure](backup-restore.md) only for data recovery with explicitly approved reconciliation.
