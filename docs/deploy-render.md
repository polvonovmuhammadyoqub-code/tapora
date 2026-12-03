# Render deployment template

`render.yaml` describes one free Node web service. It builds the npm workspaces from the repository root and hosts the API, WebSockets and five frontend routes on one origin. The Blueprint declares no database or other service. Auto-deploy is off.

| Variable | Value |
| --- | --- |
| `APP_ORIGIN` | Canonical HTTPS URL for the service and claim links |
| `DATABASE_URL` | Existing PostgreSQL connection URL over TLS with `schema=tapora` and a connection suitable for Prisma migrations |
| `SUPABASE_URL` | HTTPS origin of the Supabase project used for Auth |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable or legacy anon key |
| `TRUST_PROXY_HOPS` | Number of trusted proxy hops. The template sets one for Render ingress |

The free service runs `prisma migrate deploy` before starting. Its database user must be able to migrate the private schema. For field use, migrate separately with a migration credential and grant a restricted runtime role access to the needed tables. Use a direct or session-capable database connection for migrations. Set the Supabase site URL to `APP_ORIGIN` and provision named accounts through an approved process. Grant staff memberships and admin roles through an operator-controlled database process. Deliver terminal credentials via a secure channel and record only their digest in the database.

Keep local seeding credentials out of the service. Free services can idle and cold-start. Confirm the hosting region, data retention and access procedures for the Uzbekistan pilot before handling real data. Real POS, NFC and checkout tests are prerequisites for field use.
