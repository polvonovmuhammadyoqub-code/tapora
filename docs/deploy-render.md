# Deploy TAPORA on Render

For the final retail pilot migrations and controlled cutover, use the [retail pilot release runbook](retail-pilot-release.md).

The Blueprint defines one Node web service with manual deployment, a database readiness check, and a graceful shutdown window. It uses the free web plan and declares no managed database or paid service. Use that configuration for synthetic staging. A live pilot needs an approved, continuously available host, an external PostgreSQL database, and a Supabase Auth project in an approved region. Keep one application process until rate limiting and Socket.IO distribution are shared between instances. [Render free-plan behavior](https://render.com/docs/free)

## Prepare Supabase PostgreSQL 17

The Tapora project is `jqbrttxqchesgomfhtwp` in Frankfurt. Confirm the project reference in the Dashboard before making any changes. The PostgreSQL 17.12 CI job applies all committed Prisma migrations to a fresh database and verifies runtime permissions over TLS. The hosted rollout still requires the approved migration and runtime credentials for this project. [Tapora project](https://supabase.com/dashboard/project/jqbrttxqchesgomfhtwp)

1. Select the reviewed commit and wait for CI. If importing existing TAPORA data, take a backup and rehearse a logical restore with PostgreSQL 17 client tools before cutover. Preserve the Supabase Auth UUIDs referenced by the restored data and reconcile counts before opening access. [Backup and restore](backup-restore.md)
2. From the Tapora **Connect** panel, copy the direct connection for a release runner with IPv6, or the **Session pooler** connection on port `5432` for an IPv4-only runner or Render. Use the exact host shown. With the session pooler, the username is the database role followed by `.jqbrttxqchesgomfhtwp`. Avoid the transaction pooler on `6543` for this release procedure and the persistent TAPORA process. This setup needs no paid IPv4 add-on. [Supabase connections](https://supabase.com/docs/guides/database/connecting-to-postgres)
3. Download the server root certificate from **Database → Settings → SSL Configuration**. Use that CA for the selected endpoint and verify the hostname. Coordinate enabling **Enforce SSL** with the project owner. It can disconnect existing plaintext clients. [Supabase SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement)
4. On the new Tapora database, have the project database administrator create two dedicated login roles. Skip role creation for an existing role after verifying its ownership and grants. Use the administrator’s verified TLS connection to `postgres`. For a fresh schema, grant the migration role permission to create it.

```sql
CREATE ROLE tapora_migration LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE tapora_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT CONNECT, CREATE ON DATABASE postgres TO tapora_migration;
GRANT CONNECT ON DATABASE postgres TO tapora_runtime;
```

Set each password with `psql`’s interactive `\password tapora_migration` and `\password tapora_runtime` commands or the project’s approved secret workflow. Store both securely. The runtime login must remain separate from the migration owner. Keep the `tapora` schema out of the Supabase Data API exposed schemas. Configure Auth's site URL to the exact Render HTTPS origin. Allow only the callbacks the app uses. Use a modern project publishable key and provision approved test identities through Supabase Auth.

### Apply and verify the migrations

Inject `MIGRATION_DATABASE_URL` into a trusted release runner using the migration login. Prisma CLI and the Node runtime have different TLS query parameters. Percent-encode URI passwords and certificate paths as needed.

| Client | Required options |
| --- | --- |
| Prisma migration engine | `schema=tapora&sslmode=require&sslaccept=strict&sslcert=<absolute-path-to-downloaded-CA>` |
| Node runtime | `schema=tapora&sslmode=verify-full&sslrootcert=<absolute-path-to-downloaded-CA>` |
| `psql`, `pg_dump`, and `pg_restore` profiles | `sslmode=verify-full` and `sslrootcert` with the downloaded CA. Use the protected password file or secret manager |

For the Prisma URL, `sslaccept=strict` enforces certificate validation and `sslcert` supplies the server CA. The Node adapter uses `sslrootcert` and verifies the service hostname with `verify-full`. Keep the migration URL and password off Render and out of shell history, command arguments and logs. [Prisma PostgreSQL connection settings](https://www.prisma.io/docs/orm/overview/databases/postgresql#ssl)

```sh
npm ci
npm run db:migrate
npm exec -- prisma migrate status
npm exec -- prisma migrate diff --from-config-datasource --to-schema server/prisma/schema.prisma --exit-code
psql 'service=tapora_migration' -v runtime_role=tapora_runtime -f infra/postgres/runtime-grants.sql
psql 'service=tapora_runtime' -c '\conninfo' -c 'SELECT current_user, version FROM tapora."PilotReadiness";'
```

Verify that migration status is up to date and drift reports no differences. The last command should show TLS and `tapora_runtime` as the database role. The runtime can write operational records and append audit events. Its grants exclude schema creation, audit updates, platform admin changes and terminal credential changes. After initial setup the project administrator can revoke the temporary database-level `CREATE` grant from `tapora_migration`. The migration role keeps ownership of `tapora` for subsequent releases. Rerun the grants after schema changes. Provision a synthetic merchant, branch, terminal and staff memberships through the approved operator workflow. `npm run db:seed` is for the local stack only.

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
| `DATABASE_URL` | Runtime login URI containing `schema=tapora&sslmode=verify-full&sslrootcert=/etc/secrets/supabase-ca.crt` |
| `SUPABASE_URL` | Supabase project HTTPS origin |
| `SUPABASE_PUBLISHABLE_KEY` | Project's publishable key |
| `TRUST_PROXY_HOPS` | `1` for direct Render ingress. Verify separately before adding another proxy |
| `PORT` | Render supplies it. TAPORA listens on `0.0.0.0` |

In the Render service’s **Environment → Secret Files**, add the downloaded database CA as `supabase-ca.crt`. Supply the runtime URL in the service's protected environment. [Render environment configuration](https://render.com/docs/configure-environment-variables)

Leave `MIGRATION_DATABASE_URL`, `AUTH_JWT_SECRET`, every `LOCAL_*` variable, and any Supabase admin or service-role key out of the web service. For Telegram, configure the approved bot token and chat bindings only where needed. See [Telegram operations](phase2-operations.md#telegram). The Blueprint does not schedule a worker.

After the migration and grants are in place, manually deploy the release commit. The web start command never performs migrations. Readiness responds `200` only after the database accepts a query and exposes the required migration marker and receipt read privilege. `/livez` confirms process liveness even during a database outage. Neither check makes external Auth calls. Verify Auth separately with a named test account and a real sign-in. [Render health checks](https://render.com/docs/health-checks)

If `/livez` returns 200 and `/healthz` returns 503, look for the `readiness_failed` event on the build that includes readiness diagnostics. It records a fixed reason when the failure changes. The public endpoint continues returning only `{"status":"unavailable"}`. For connection, authentication or TLS failures, verify the runtime role, session pooler host and port, and the readable `/etc/secrets/supabase-ca.crt` secret file on the service. For version or permission failures, check `tapora."PilotReadiness"` and the runtime grants. Keep TLS verification and the readiness gate enabled.

## Password recovery

In Supabase **Authentication → URL Configuration**, set **Site URL** to the public Tapora origin and add the exact **Redirect URL** `https://tapora-pilot.onrender.com/account/recovery`. Keep any existing Telegram callback entries. In **Authentication → Email Templates → Reset Password**, use the standard `{{ .ConfirmationURL }}` link so Supabase verifies the one-time email token before redirecting to Tapora. [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)

Request a new email from the intended workspace after deploying this change. Open its link in the same browser profile that sent the request. Tapora uses a separate PKCE verifier for password recovery. It keeps the recovery session in memory and returns to the requesting workspace after saving. An account with enrolled TOTP must also verify its authenticator before changing its password. Sign in with the new password and complete MFA when accessing Super Admin. Earlier links and links opened in a different browser profile require a new request.

## Smoke test and operate

Follow the [Telegram release procedure](telegram.md#approved-rollout-on-the-existing-service) before enabling the customer bot and OAuth integration. It uses the existing web service and PostgreSQL database.

```sh
curl --fail-with-body --silent --show-error "$APP_ORIGIN/livez"
curl --fail-with-body --silent --show-error "$APP_ORIGIN/healthz"
curl --fail-with-body --silent --show-error "$APP_ORIGIN/api/v1/config"
```

- With approved synthetic accounts, sign in, record a sale, issue a QR, claim it on a second account, download its PDF, and check the merchant's Asia/Tashkent report. Use a second sale for NFC pairing. Verify outbound WebSocket traffic and the private wallet refresh. For a separate frontend deploy, proxy the API and WebSocket on the canonical origin. [Frontend examples](antigravity-integration.md)
- Consult the Render Logs tab. JSON events contain a generated `requestId`, a coarse route group, status and elapsed time. They omit raw URLs and queries, headers, user identifiers, and bodies. Track sustained readiness failures, rising `503` and `429` rates, startup or shutdown failures, and prolonged database saturation. Correlate reports by the `X-Request-ID` response header. Review redaction before forwarding logs externally. [Render log streaming](https://render.com/docs/log-streams)
- A new version failing readiness stays out of service. If the deployment regresses after cutover, pause writes if data integrity is in doubt and roll back the application to a known-good compatible revision. Preserve the database and audit trail. The Phase 3 migration is additive, with the terminal-assignment invariant and stronger handoff constraint. To return temporarily to older application code, confirm it can create handoffs under the new constraint. If it cannot, deploy a forward fix. Use the restore runbook for data recovery.

### Production migration from GitHub Actions

Use **TAPORA Production Migration (Controlled)** on the `main` branch. The workflow checks out the reviewed release SHA separately and uses only the existing `production` secret `TAPORA_MIGRATION_PASSWORD`. Set the GitHub `production` environment to **Selected branches and tags**, with exactly one rule of type **Branch** named `main`. The workflow checks environment protection before starting the job that can access the secret.

On Supabase, enable **Enforce SSL on incoming connections** under the existing project's **Database Settings → SSL Configuration**. Supabase uses this setting for both connections in the session-pooler path. Verify existing database clients use TLS before enabling enforcement because Supabase closes unencrypted connections. The GitHub-hosted runner tested for this project can reach the IPv4 session pooler on port 5432 and has no IPv6 route to the direct endpoint. [Supabase SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement) · [PostgreSQL connection statistics](https://www.postgresql.org/docs/17/monitoring-stats.html#MONITORING-PG-STAT-SSL-VIEW)

1. Run with **status**. It verifies the Supabase root fingerprint on DER bytes, validates the pooler certificate chain and hostname, connects with libpq over hostname-verified TLS, requires PostgreSQL to confirm TLS 1.2 or 1.3 on the pooler-to-database connection, checks the production ledger against the exact migration checksums, and confirms the pending migration with Prisma. An unexpected ledger or a Prisma connection failure stops the operation.
2. Verify the backup and confirm `TELEGRAM_AUTH_ENABLED=false` on the existing Render service. Configure a **Required reviewers** rule on the `production` environment. Run with **apply**, then approve that workflow's production job in GitHub after reviewing the checked-out release SHA. The workflow checks for the reviewer rule before it can enter the protected job. It runs Prisma, verifies history and drift, reapplies restricted grants, and checks the required objects and runtime privileges. If the migration committed but a post-migration check failed, the same approved workflow can resume only from a matching four-migration ledger.
3. Review the resulting CI and migration runs before approving the application release. This workflow does not deploy to Render or activate Telegram. After release approval, confirm the deployed commit and both health endpoints, then follow [Telegram activation and rollback](https://github.com/polvonovmuhammadyoqub-code/tapora/blob/7ac9fe2b8843c923b39d9968fbaf9578267882e3/docs/telegram.md#approved-rollout-on-the-existing-service).
