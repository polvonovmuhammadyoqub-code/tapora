# Controlled retail pilot release

Tapora provides a non-fiscal digital copy. Keep producing and handing out the original fiscal receipt using the approved POS. Tapora does not submit to Soliq or replace the merchant's fiscal workflow.

## Before approving release

- Confirm the selected commit's CI passed PostgreSQL 17.12 migration, drift, restricted runtime role, Chromium and WebKit checks. Confirm that all four current migration names and checksums match the deployed ledger. The two added migrations are `20261206000000_retail_handoffs` and `20261206010000_retail_onboarding`.
- Take a verified backup according to the [backup and restore runbook](backup-restore.md). Keep the existing Render deployment and a copy of its release SHA available. Limit the initial rollout to named merchants, branches, tills and staff.
- Use the existing Supabase project and existing Render service. Verify the exact existing Auth and Telegram configuration. Follow the [Super Admin bootstrap procedure](#super-admin-bootstrap) for the account used for review.
- If using email sign-up, permit the canonical `/merchant/`, `/cashier/`, and `/handoff/*/save` Supabase return paths on the production HTTPS origin, and require verified email. Where email self-registration is disabled, provision the named email identity through the existing operator process. After email verification or a new browser tab, cashiers can reopen the original invitation. The invitation itself grants only the named branch and email.
- Keep the running Telegram bot, OAuth provider and webhook settings. Never substitute the local synthetic auth or bot configuration. Retain operator-approved delivery preferences and the existing worker scheduling. No additional service or paid SMS is required.

## Super Admin bootstrap

1. On the production HTTPS origin, open [/admin/?mfa=setup](https://tapora-pilot.onrender.com/admin/?mfa=setup) and sign in to the intended account with its verified email. Start authenticator setup, scan the private QR code or enter the setup key, and verify a fresh six-digit code. Keep the QR code and setup key private.
2. Check that the screen confirms a verified authenticator and AAL2, then give the displayed user UUID to the authorized production database owner. The owner independently matches the UUID to the intended verified account in the production Supabase project, confirms its TOTP factor is verified and its Tapora account is unsuspended, and records the authorization for the grant.
3. Using the trusted migration identity, the owner sets `tapora."User"."isAdmin" = true` for that UUID only and verifies exactly one unsuspended row was updated. The admin UI and runtime role cannot assign Super Admin.
4. In a fresh browser session, sign in at `/admin/` with the approved account. Confirm the admin data requires the authenticator challenge and that Business applications loads after successful verification.

If an incorrect code was entered, try a fresh code from the same authenticator entry. To replace an unfinished setup, select **Restart incomplete setup**, or reload the setup page and select **Start authenticator setup**. Scan the replacement QR code before entering a code. Tapora preserves verified factors.

### Protected workflow for the approved initial account

1. Review and merge the bootstrap workflow and its scripts into `main`. Confirm that the `production` environment still allows only `main` and requires a production reviewer.
2. In **Actions → TAPORA Production Super Admin Bootstrap (Controlled)**, select **Run workflow**, choose **main**, and submit. Wait for the grant job to request the production review. The reviewer should confirm the run uses the reviewed commit and the approved identity.
3. When the reviewer is ready, use a trusted private client for the production Supabase project. Sign in as the approved account, verify a current TOTP code, and confirm the resulting session reports AAL2. Save only its fresh access token as the `TAPORA_BOOTSTRAP_AAL2_TOKEN` secret under **Settings → Environments → production**. Keep the migration credential in `TAPORA_MIGRATION_PASSWORD`. GitHub reads environment secrets when the protected job starts, so the token can be set while the run waits. [When GitHub reads secrets](https://docs.github.com/en/actions/reference/security/secrets#when-github-actions-reads-secrets)
4. After the secret is saved, the configured reviewer selects **Review deployments → production → Approve and deploy** promptly. The job verifies the fresh session with the pinned Supabase project and checks the approved account, verified email and TOTP. The migration role then updates exactly one unsuspended row inside a transaction. A passing log says **Verified: one unsuspended Tapora user was granted Super Admin.** If the pending review takes longer than expected, renew the token just before approval. If a run already failed, dispatch a new one and repeat the same approval sequence.
5. Remove the temporary `TAPORA_BOOTSTRAP_AAL2_TOKEN` secret and sign out of the private bootstrap client. From a fresh browser session open `/admin/`, sign in normally and complete the authenticator challenge. Confirm **Business applications** loads. The administrator flag persists in PostgreSQL across sign-ins and deploys.

## Approved production operation only

1. Review the consolidated draft and its CI. Record the immutable release candidate referenced by the production workflow's RELEASE_SHA. The following commit updates only that pin, so no commit needs to contain its own hash.
2. After separately approving the merge, bring the draft into main with a merge commit that preserves the reviewed SHA in main's history. Keep automatic Render deployment off.
3. On main, run the protected migration workflow with operation status. Check the exact candidate SHA in the workflow, both TLS checks, four baseline checksums, zero baseline drift and exactly the two named pending migrations. If the production environment requests review, identify this as the status run before approval.
4. Verify a fresh encrypted backup for the pinned release using the [protected cloud workflow](backup-restore.md#github-actions-retail-backup-and-restore) or the [approved Windows procedure](backup-restore.md#windows-retail-backup-and-restore). Save the private evidence. Set TAPORA_RETAIL_VERIFIED_BACKUP on the GitHub production environment to the value issued by the script.
5. Under separate migration approval, dispatch apply on main. The required reviewer verifies the private restore evidence, exact SHA and freshness before approving the job. Confirm the native Prisma apply recorded six completed migrations with matching checksums, zero drift, retail readiness and the restricted grants before approving a Render deployment.

In the existing Render service, manually deploy the approved SHA using the existing build, start and health commands. Keep the runtime TLS URI and existing Telegram secrets in Render. Confirm the deployment SHA and HTTPS responses from `/livez` and `/healthz`. Check Auth with an operator-approved test identity and confirm the admin rejects the password-only session and works at AAL2.

## Hardware and live smoke tests

1. Use the terminal's `publicId` to program a single standard HTTPS NDEF URI record on its NTAG213, using `https://tapora-pilot.onrender.com/tap/{terminalPublicId}`. Read the URL back, confirm both iOS and Android open it, and lock the tag only after verifying its assignment. Record the store, lane and terminal inventory assignment.
2. At the till, record a non-fiscal pilot copy and start a pairing. Tap the tag, enter the cashier's sale code, read the device's eight-digit code back in person, and confirm. Open the same tag before the next sale and confirm no receipt is shown. Repeat across two consecutive sales, including two customers connecting concurrently and two terminals operating at the same time. Test QR fallback, cancellation, expiry, stale codes, and a lost network acknowledgement. Preserve the POS event ID and idempotency key on retries.
3. Test guest PDF first, then optional wallet save through email and Telegram. Check receipt ownership from another account. With a permitted production test chat, verify receipt opt-in, genuine Telegram OTP, delivery, private PDF, and notice status. Synthetic tests cover only the mocked Telegram transport.
4. On the warm production service, collect both checkout-confirmation-to-visible and QR-to-connected timings on representative iOS and Android devices and networks. Record sample size, median and tail latency, including separate cold-start measurements. Compare with the one-to-three-second target. Record real fiscal receipt handling separately.

## Rollback

Pause pilot checkout handoffs and staff provisioning if a release issue affects authorization or receipt integrity. Keep existing POS sales and mandated fiscal receipts running. Preserve the database, ownership records and append-only audit logs. Prefer a reviewed forward fix. If service restoration requires a Render rollback to the previous known-good SHA, leave the two additive migrations in place and stop using the new pilot lanes and admin operations while older code is running. The previous application does not enforce the new pairing, suspension or MFA policies. Use only the previous approved workflow during that rollback and ensure affected accounts and lanes cannot use it. Never roll database history backward or drop receipt tables as an application rollback. Follow the [restore procedure](backup-restore.md) only for data recovery with explicitly approved reconciliation.
