# Phase 2 operations

Use the existing Docker Compose stack. Run `npm ci`, `npm run db:generate`, `npm run db:migrate` and `npm run db:seed`. Phase 2 adds an in-place migration that backfills each existing line with its original merchant. It preserves the original receipt ingestion and handoff protocol. The test suite uses synthetic tenants, accounts, product prices and a Telegram transport stub.

## Security and operations

The private PostgreSQL schema remains behind the authenticated API. Phase 2 adds tenant-qualified foreign keys for catalog, branch, stock, receipt and refund records. Customer resource queries scope to the verified Supabase account. An idempotency reservation and audit event commit alongside each advanced mutation. Tenant-visible business audit rows omit payloads, credentials and claim tokens. Receipt and inventory locks serialize conflicting writers. Reports use one consistent database snapshot.

Refund records, stock movements, program rules, awards and offers are functional pilot data. Awards and cashback entries have no funding, transfer or redemption capability. Product verification is an operator workflow. Verify barcode, package size and product-to-GTIN mapping with the merchant before enabling observed price sharing. Current prices, physical inventory, timers for warranty alerts and real offer fulfillment depend on external integrations or operational workflows.

Exports are generated in memory for one interval and capped at 100 product rows. Larger installations should measure query and export times with a representative dataset. Excel stores monetary totals as text to preserve integer precision. The embedded Noto Sans font is distributed under the included Open Font License.

## Telegram

An owner can opt in and enqueue an aggregate report through the API. The job records the requested interval, a snapshot of totals, and a delivery state. No customer names, individual sales, receipt links or credentials enter the message.

For a real deployment, first obtain the merchant owner's approval and verify the intended chat and its membership. Configure `TAPORA_TELEGRAM_BOT_TOKEN` and `TAPORA_TELEGRAM_CHAT_BINDINGS` (a JSON object from merchant UUID to numeric chat ID string) in the server-side environment. The chat ID strings are formatted as decimal integers; Telegram group IDs may be negative. Each merchant binding must be reviewed by the operator, and the bot must be allowed to post to the chat. Disable reporting and clear pending work before moving a merchant to a different chat. Keep the token and bindings out of the client and version control.

After building the server, `npm run telegram:send` drains at most 50 eligible pending jobs. A separately configured operator schedule can run it periodically. Concurrent workers claim disjoint jobs with row locks. Disabling the setting cancels pending deliveries. A job already being sent cannot be recalled. Verified failures and uncertain outcomes are terminal for automatic retries, because Telegram can receive a message even when its response is lost. The worker marks a job left in `SENDING` for ten minutes as `UNKNOWN` on its next run. Reconcile that status with the chat before any manual reissue. Merchant chat access and live delivery require external credentials and partner approval.

## Privacy-preserving assistant boundary

The working endpoint returns a local monthly spending context after explicit, revocable opt-in. It returns null for fewer than three owned receipts and otherwise returns net monthly spending and count only. It excludes identifiers, receipt lines, merchant or branch names, category labels, warranty notes, shopping-list text, consent grants and access tokens. Access is audited with the account ID alone. It never sends data to a provider and returns no generated answer.

For a future provider integration, keep the aggregation and consent checks server-side. Give the user a clear preview of the fields and the destination before each request. Recheck consent immediately before egress and apply a per-account limit and tight timeout. Send only the aggregate required for the selected intent and an ephemeral request identifier. The provider receives no privileged TAPORA credential or direct database, search, messaging or transaction tools. If free text is introduced, treat it and provider responses as untrusted and apply independent sensitive-data screening. Do not persist prompts or responses in application diagnostics. Evaluate provider retention and regional handling, deletion workflows, consent revocation, and accuracy against synthetic fixtures before enabling any real data transfer. Start with explanations and answer drafting. Money movement, financial advice and autonomous account changes remain outside the assistant's scope.
