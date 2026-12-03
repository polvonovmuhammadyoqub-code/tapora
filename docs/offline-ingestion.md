# Offline ingestion

The agent workspace provides a local IndexedDB outbox for synthetic events. Connect a terminal while online first, then **Queue simulated sale** to persist a sale if the connection drops. Use **Sync queued sales** to submit. Entries survive reload. Reconnecting after a reload requires the terminal credential and network access. The key stays in memory and the browser outbox holds synthetic sale payloads.

## Native POS agent design

1. Capture a completed sale from a vendor-supported, read-only source after the fiscal POS records it. In one durable local transaction, save the stable POS sale ID, terminal ID, original sale instant, normalized payload and one generated idempotency key. Commit that entry before acknowledging local capture.
2. Persist the outbox in a device-private database such as SQLite. Enforce local uniqueness on terminal ID plus POS sale ID. Keep the payload and both IDs immutable across retries. Keep the terminal credential in the system credential store. Apply disk protection, access controls, retention and queue-size limits before handling real data.
3. Use one worker per terminal or a durable row lease across processes. Send the original payload and key. Remove or mark delivered only after a `200` or `201`. If the process crashes after the server commits but before the local acknowledgement, the retry sees the original receipt ID.
4. Keep entries pending on network failure or `5xx`. Retry with bounded exponential backoff and jitter, honoring `Retry-After` on `429`. Pause and alert an operator on credential or terminal authorization errors. Quarantine invalid payloads and `409` conflicts for reconciliation with the original identities. Record queue age, count and last sync without logging payloads or keys.
5. Issue QR or NFC handoffs after an acknowledged ingestion using its exact receipt ID. The fiscal POS continues checkout and original receipt issuance during an outage.

The browser simulator uses manual sync and retains invalid or conflicting rows for review. Automatic scheduling, native POS export, device provisioning and protected local storage for real receipts remain field-pilot work.
