# Working on TAPORA

- Use Node.js from `.nvmrc`, npm workspaces and the committed lockfile. Run commands from the repository root.
- Read [the API contract](docs/api.md) and [the pilot architecture](docs/architecture.md) before changing authorization, payment data, or handoffs. Keep frontend contract types in `packages/shared` and server-side authorization in `server`.
- Money is represented in integer tiyin. Preserve tenant filters, database relationship constraints, and transactional idempotency and claim guarantees. Add a Prisma migration for schema changes and test on PostgreSQL.
- Keep synthetic flows labeled non-fiscal. The fiscal POS remains authoritative. Require per-transaction pairing and customer authentication for NFC. Keep credentials, claim tokens and private receipt data out of logs and version control.
- Verify with `npm run lint`, `npm run typecheck`, `npm run build` and `npm test` against the seeded local stack. Cover changes to permission boundaries and concurrency with integration tests.
