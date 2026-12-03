# Deploy TAPORA on Render

The Blueprint defines one Node web service with manual deployment, a database readiness check, and a graceful shutdown window. It uses the free web plan and declares no managed database or paid service. Use that configuration for synthetic staging. A live pilot needs an approved, continuously available host, an external PostgreSQL database, and a Supabase Auth project in an approved region. Keep one application process until rate limiting and Socket.IO distribution are shared between instances. [Render free-plan behavior](https://render.com/docs/free)

## Prepare the release

1. Select the exact reviewed Git commit and wait for its CI. Run the [backup and restore procedure](backup-restore.md). Confirm that the application and database providers support verified TLS and the approved data location.
2. In the target PostgreSQL database, use a dedicated migration login that owns the private `tapora` schema. Create a separate login named `tapora_runtime` without schema ownership, elevated role memberships, `CREATEDB`, `CREATEROLE` or `BYPASSRLS`. Use the provider's secure credential workflow. Give the runtime login permission to connect to this database. Require PostgreSQL 16 to match CI and the restore drill.
3. Set the Supabase site URL to the exact HTTPS app origin. Allow only the needed callback URLs if the frontend uses redirects. Manage account provisioning and staff assignment through approved operations. Use a project publishable key. If Auth and TAPORA use the same PostgreSQL service, keep `tapora` outside the Supabase Data API exposed schemas.
4. From a trusted release runner, use a secret manager to inject the one-time `DATABASE_URL` pointing to the migration login with `schema=tapora&sslmode=verify-full`. Use a direct or session-capable connection. Run these commands from the reviewed checkout. Remove the migration credential from the runner environment after use.

```sh
npm ci
npm run db:migrate
psql 'service=tapora_migration' -v runtime_role=tapora_runtime -f infra/postgres/runtime-grants.sql
psql 'service=tapora_runtime' -c 'SELECT version FROM tapora."PilotReadiness";'
```

The `psql` service profiles are libpq entries for the same database, with the matching usernames and `sslmode=verify-full`. Store passwords using the release runner's secret mechanism or a protected `PGPASSFILE`. Configure CA trust with a provider-approved certificate. Node can use `NODE_EXTRA_CA_CERTS` pointing to a secret file if the provider CA isn't in its trust store. Avoid putting passwords into command arguments or logs. The explicit grants allow the application to write operational records and append audit events. The runtime cannot migrate the schema or update audit events, platform admin flags, or terminal credentials. Rerun and review the grant script with every schema change.

## Create or update the web service

If you already have an approved Render service, point it at the reviewed branch and use the settings below. For a synthetic staging service, use **New → Blueprint** and select the repository and reviewed branch. Review the resource list and plan before applying the Blueprint. Keep automatic deployments disabled so migrations and application deployments stay in order. [Render Blueprint configuration](https://render.com/docs/blueprint-spec)

| Setting | Value |
| --- | --- |
| Root directory | Repository root |
| Build | `npm ci --include=dev && npm run db:generate && npm run build` |
| Start | `node server/dist/index.js` |
| Health check | `/healthz` |
| Node version | `.nvmrc` |
| `NODE_ENV` | `production` |
| `APP_ORIGIN` | Canonical HTTPS origin, with no path or query |
| `DATABASE_URL` | Runtime login URI containing `schema=tapora&sslmode=verify-full` |
| `SUPABASE_URL` | Supabase project HTTPS origin |
| `SUPABASE_PUBLISHABLE_KEY` | Project's publishable key |
| `TRUST_PROXY_HOPS` | `1` for direct Render ingress. Verify separately before adding another proxy |
| `PORT` | Render supplies it. TAPORA listens on `0.0.0.0` |

Leave `AUTH_JWT_SECRET`, every `LOCAL_*` variable, and any Supabase admin or service-role key out of the web service. For Telegram, configure the approved bot token and chat bindings only where needed. See [Telegram operations](phase2-operations.md#telegram). The Blueprint does not schedule a worker.

After the migration and grants are in place, manually deploy the release commit. The web start command never performs migrations. Readiness responds `200` only after the database accepts a query and exposes the required migration marker and receipt read privilege. `/livez` confirms process liveness even during a database outage. Neither check makes external Auth calls. Verify Auth separately with a named test account and a real sign-in. [Render health checks](https://render.com/docs/health-checks)

## Smoke test and operate

```sh
curl --fail-with-body --silent --show-error "$APP_ORIGIN/livez"
curl --fail-with-body --silent --show-error "$APP_ORIGIN/healthz"
curl --fail-with-body --silent --show-error "$APP_ORIGIN/api/v1/config"
```

- With approved synthetic accounts, sign in, record a sale, issue a QR, claim it on a second account, download its PDF, and check the merchant's Asia/Tashkent report. Use a second sale for NFC pairing. Verify outbound WebSocket traffic and the private wallet refresh. For a separate frontend deploy, proxy the API and WebSocket on the canonical origin. [Frontend examples](antigravity-integration.md)
- Consult the Render Logs tab. JSON events contain a generated `requestId`, a coarse route group, status and elapsed time. They omit raw URLs and queries, headers, user identifiers, and bodies. Track sustained readiness failures, rising `503` and `429` rates, startup or shutdown failures, and prolonged database saturation. Correlate reports by the `X-Request-ID` response header. Review redaction before forwarding logs externally. [Render log streaming](https://render.com/docs/log-streams)
- A new version failing readiness stays out of service. If the deployment regresses after cutover, pause writes if data integrity is in doubt and roll back the application to a known-good compatible revision. Preserve the database and audit trail. The Phase 3 migration is additive, with the terminal-assignment invariant and stronger handoff constraint. To return temporarily to older application code, confirm it can create handoffs under the new constraint. If it cannot, deploy a forward fix. Use the restore runbook for data recovery.
