# Pilot architecture

One Express process hosts five React/Vite builds and the same-origin HTTP and Socket.IO endpoints. PostgreSQL is the durable source of truth. Supabase assigns user UUIDs. TAPORA maintains staff membership and administrator permissions separately. Account provisioning and staff and terminal onboarding are operator-controlled. Local seeding creates synthetic accounts and fixtures for two tenants.

```mermaid
flowchart LR
    P[Existing fiscal POS] --> F[Original fiscal receipt]
    P -. Future completed sale export .-> A[TAPORA adapter]
    S[Simulated POS] --> A
    A -->|Authenticated sale and stable key| H[Express API]
    H --> D[(PostgreSQL)]
    H -->|Verify human identity| U[Supabase Auth]
    K[Cashier] -->|Issue handoff for selected sale| H
    C[Customer] -->|Connect and view as guest or save to wallet| H
    H -->|Private refresh event| C
```

## Authorization and persistence

- A merchant is a tenant. Stores belong to merchants, and a terminal belongs to one store in its merchant. Composite foreign keys enforce those relationships and bind receipts to their own terminal and merchant.
- Staff memberships grant owner, manager or cashier permissions for one merchant. All three can record sales and issue handoffs for that merchant. Owners and managers can see its recent intake. The platform admin flag grants access to the read-only audit view across the pilot. Only the claimant can read a customer receipt. Supabase user metadata does not grant application permissions.
- The terminal key contains 32 random bytes and is stored as a digest. Its scope is active-terminal lookup and ingestion for the assigned terminal. Key rotation replaces the digest.
- Ingestion and the corresponding audit event commit in one transaction. Unique indexes on terminal plus POS sale ID and terminal plus idempotency key prevent duplicates. A retry succeeds only when its normalized payload matches the original request.
- Each handoff carries 32 cryptographically random bytes. PostgreSQL holds only the SHA-256 digest. Issuance and claims lock the same receipt row. A successful claim writes the token use, owner and audit event together. Tokens expire against the database clock. Rotation revokes the prior handoff across both channels.
- The private `tapora` schema has `PUBLIC` access revoked. Keep it out of Supabase Data API exposed schemas. API responses disable caching and referrers. Use a shared limiter and Socket.IO adapter before scaling past one process.

## Fiscal boundary and hardware

The simulator leaves the fiscal POS workflow untouched. It never submits transactions to Soliq or takes payments. TAPORA copies carry a non-fiscal marker at the API, database and interface layers. An eventual adapter should capture finalized sales through an approved vendor mechanism and preserve the original fiscal identifiers and receipts. Confirm the integration contract with the vendor and relevant stakeholders before implementation.

A static NFC tag opens the permanent terminal-specific URL. The customer enters the short-lived checkout code and shows a browser confirmation code to staff. The cashier verifies the exact handset and confirms it. The browser can then receive an itemized copy and PDF without signing in. The server serializes completion on the receipt row and binds the guest window to a cookie for that transaction. QR uses the same cashier confirmation and guest entitlement. Existing authenticated links remain supported for migration. [Retail contract](retail-pilot-api.md) · [Release and hardware checks](retail-pilot-release.md)
