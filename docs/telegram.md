# Telegram customer authentication and notifications

Tapora uses the existing private `tapora` PostgreSQL schema for both the web wallet and the bot. QR and NFC claims write the receipt owner, claim consumption, audit event and any eligible Telegram notice in one transaction. Refunds use the same outbox. Bot reads use the wallet's ownership filters, receipt search, spending calculations and PDF renderer.

## Identity and recovery

- New customers choose Telegram, open the bot from the Tapora page and enter its six-digit code on that same page. Tapora sends an OTP to a private Telegram chat after validating the Bot API webhook secret and matching the sender's stable numeric ID to the chat. It never uses usernames or contact names as identities.
- The browser and bot each hold a separate random challenge secret. The server stores their hashes. OTPs use a keyed, challenge-bound hash and expire after five minutes. A challenge accepts at most five guesses across resends. Each chat can receive one code per minute and three per 15-minute window. The pairing window lasts 15 minutes.
- Tapora supplies a one-time, 90-second authorization grant to the named Supabase custom OAuth client. The token exchange requires the configured client secret, the exact Supabase callback URL and an S256 verifier. The userinfo response contains only a random subject UUID. Supabase issues the normal access and refresh tokens. Tapora verifies each access token through Supabase Auth and checks the server-owned association. No email address or email verification is asserted by Telegram.
- A legacy customer signs in with their verified email and password within ten minutes, then uses **Profile → Telegram account → Link Telegram**. Supabase links the OAuth identity to the same Auth UUID. Tapora independently checks the intended account and refuses collisions. All previous receipts stay with that UUID. Staff and Super Admin continue using their existing sign-in. Telegram-only sessions cannot call staff or admin routes or acquire roles.
- A legacy customer with a recently verified password session can disconnect an old Telegram account and attach a new one. Disconnecting retires the old OAuth subject, invalidates the previous Telegram sessions at the Tapora API and cancels pending delivery to the old chat. Tapora retains the retired subject identifier for revocation and releases the Telegram chat ID. Use the Tapora disconnect control for rotation so both the wallet and bot enforce the change.
- A Telegram-only customer recovers access by recovering the same Telegram account and repeating OTP sign-in. Losing that Telegram account requires an independently verified recovery path. Tapora does not transfer a wallet based on a new chat ID, Telegram handle, claimed email or support message. Existing email accounts retain the Supabase password-reset flow for legacy recovery.

## Bot and delivery

The default menu is Uzbek. Customers can choose Russian or English in bot Settings or the Tapora profile.

| Bot action | Behavior |
| --- | --- |
| `/start`, `/menu` | Show the main menu |
| `/receipts`, `/search [page] <words>` | Search owned receipts by store, merchant, sale reference or product. History has page buttons |
| Receipt selection | Show store, Tashkent sale date, amounts, quantities, refunds and recorded warranty dates. Long product lists continue in the PDF |
| PDF button | Send the same private PDF as an attachment to the linked chat |
| Open in Tapora | Issue an opaque 15-minute receipt link. Redemption requires a valid Tapora session for the same owner and an active Telegram connection |
| `/spending` | Current-month gross, refunds, net and category amounts in Asia/Tashkent |
| `/warranties` | Upcoming warranties with receipt actions |
| `/cashback` | Settlements recorded by an approved payment reconciler |
| `/news`, `/app`, `/settings`, `/help` | Updates, app link, language, notification settings and help |
| `/unsubscribe` | Turn off updates, promotions and admin test messages. Transaction and warranty preferences remain configurable in the profile |

Updates, promotions and test messages require separate opt-in. Essential authentication and security messages are part of the connected account flow. The worker rechecks recipient, privilege and current preferences before each send. Warranty reminders are eligible during the seven calendar days leading up to expiration, keyed by warranty and expiration date. `CashbackSettlement` is separate from the simulated pilot loyalty ledger. The runtime role can only read settlements. An approved payment reconciler must provide idempotent, verified records before settled cashback notifications can be used live. Amounts are integer tiyin.

The existing Render web process polls the PostgreSQL outbox. Jobs use stable event keys and atomic row claims. A confirmed Telegram rate-limit rejection is retried with backoff, up to five attempts. Lost responses and interrupted dispatches are tracked as `UNKNOWN` because Telegram does not provide an idempotency key for `sendMessage`. They are never resent automatically. Super Admin can retry confirmed campaign failures. A bot delivery failure cannot undo a wallet claim. Free Render sleep can delay background delivery until the service is awake. OTPs are sent from the verified request and their plaintext is never persisted. Customers can request a new one after the cooldown.

## API contracts

All paths below start with `/api/v1`. The wallet and admin routes accept a Supabase bearer access token. Responses are private and disable caching.

| Method and route | Input and result |
| --- | --- |
| `GET /config` | When enabled, adds `telegram: {provider, username}` alongside the existing public config |
| `POST /telegram/auth/challenges` | From the app origin. JSON `{state, pkce, clientId, responseType, redirectUri, method, link}`. Returns `201 {browserToken, botUrl}`. Linking requires a recent verified password bearer |
| `POST /telegram/auth/resend` | `{browserToken}`. Returns 204 or 429 while the code budget is exhausted |
| `POST /telegram/auth/verify` | `{browserToken, otp}`. Returns `{redirectUrl}` with a one-use OAuth code. Wrong, expired or used OTPs return 401 |
| `POST /telegram/auth/token` | OAuth authorization-code exchange. Uses the named client credentials, exact redirect URI and S256 PKCE. Returns a short-lived provider token |
| `GET /telegram/auth/userinfo` | Provider bearer token. Returns only `{sub}` |
| `POST /telegram/webhook` | Telegram Bot API updates with `X-Telegram-Bot-Api-Secret-Token`. Duplicate updates are acknowledged without replaying work |
| `GET /customer/telegram` | `{connected, canLink, canDisconnect, connectedAt, preferences}` |
| `PUT /customer/telegram/preferences` | Full preferences object, including `locale`, `receiptNotices`, `refundNotices`, `warrantyNotices`, `cashbackNotices`, `updateNotices`, `promotionNotices` and `testNotices` |
| `DELETE /customer/telegram` | Recent verified email/password session required. Returns 204 |
| `POST /customer/telegram/receipt-links` | `{token}` from the fragment. Returns `{receiptId}` to the matching customer or 404 for invalid, expired or unrelated links |
| `POST /admin/telegram/campaigns/preview` | Super Admin. Takes `{kind, audience, targetId, textUz, textRu, textEn}` and returns eligible count and localized preview |
| `POST /admin/telegram/campaigns` | Same input and required `Idempotency-Key`. Returns `{id,replayed}`. Kind is `UPDATE`, `PROMOTION` or `TEST`. Broadcast audience is a locale or null for all eligible customers. Tests specify one opted-in wallet UUID. Uzbek text is required. Russian and English may be null |
| `GET /admin/telegram/campaigns` and `GET /admin/telegram/campaigns/:id` | Recent campaigns, delivery counts by state and campaign audit entries on detail |
| `POST /admin/telegram/campaigns/:id/retry` | Required `Idempotency-Key`. Requeues confirmed failures. `UNKNOWN` remains excluded |

## Approved rollout on the existing service

1. Confirm access to the existing Tapora Render service and Supabase project. Verify that its current database readiness and TLS settings are healthy. Back up the hosted database and run the fourth Prisma migration, `20261204000000_telegram_auth_notifications`, through the trusted migration runner. Apply the revised runtime grants and verify drift. Keep the schema out of the Supabase Data API. [Render deployment runbook](deploy-render.md)
2. Rotate any bot token that has been shared. Add the following settings to the existing Render service using protected environment settings. Generate each secret independently with at least 32 random bytes encoded as base64url. Retain the existing `SUPABASE_URL`, publishable key, verified TLS database URL and app origin. The web service needs no Supabase service-role key.
3. In Supabase Auth, enable manual identity linking and keep the existing email provider. Keep account signup available for the OAuth provider. Register an OAuth2 provider named `custom:tapora-telegram` with client ID `tapora-telegram`, client secret matching Render, PKCE enabled, and **Email optional** enabled. Use the public HTTPS authorization URL `/telegram/authorize`, token URL `/api/v1/telegram/auth/token` and userinfo URL `/api/v1/telegram/auth/userinfo` on the existing Render origin. Confirm that the provider callback is `<SUPABASE_URL>/auth/v1/callback`. Add the exact Tapora HTTPS URLs `/telegram/callback` and `/account/recovery` to Supabase Auth's redirect allowlist. [Supabase custom OAuth](https://supabase.com/docs/guides/auth/custom-oauth-providers)
4. After explicit release approval, deploy on the existing service with `TELEGRAM_AUTH_ENABLED=true`. Set Telegram's webhook to the existing HTTPS origin plus `/api/v1/telegram/webhook`, with the same webhook secret and `allowed_updates` set to `["message","callback_query"]`. From an approved operator shell, inject the rotated bot token and webhook secret with the secret manager and run the following. [Telegram Bot API](https://core.telegram.org/bots/api#setwebhook)

| Render environment variable | Value |
| --- | --- |
| `TELEGRAM_AUTH_ENABLED` | `false` until approved activation |
| `TELEGRAM_BOT_TOKEN` | Rotated BotFather token |
| `TELEGRAM_BOT_USERNAME` | `Tapreceipt_bot`, without an at-sign |
| `TELEGRAM_WEBHOOK_SECRET` | Independent secret for webhook authentication |
| `TELEGRAM_OTP_SECRET` | Independent OTP hashing secret, with a separate key derived for receipt links |
| `TELEGRAM_OAUTH_CLIENT_SECRET` | Independent secret shared only with the Supabase custom provider |

```sh
node --input-type=module <<'JS'
const { APP_ORIGIN, TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET } = process.env;
if (!APP_ORIGIN?.startsWith('https://') || !TELEGRAM_BOT_TOKEN || !TELEGRAM_WEBHOOK_SECRET) process.exit(1);
try {
  const hook = new URL('/api/v1/telegram/webhook', APP_ORIGIN);
  const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: hook.href, secret_token: TELEGRAM_WEBHOOK_SECRET,
      allowed_updates: ['message', 'callback_query'], max_connections: 5,
    }),
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
  });
  const result = await response.json();
  if (!response.ok || result.ok !== true) process.exit(1);
  console.log('Telegram webhook configured.');
} catch {
  process.exit(1);
}
JS
```

5. Before public use, test a new registration and an existing customer link with approved test accounts. Check real Telegram OTP and PDF delivery, QR and NFC claims, refund and warranty notifications, unsubscribe, revoked account behavior and mobile Safari, Android Chrome and desktop. Confirm receipt ownership with a second account. Bot transport and the OAuth broker in local Telegram browser tests are mocked. The existing browser suite still runs against the actual local Supabase Auth service for password sign-in.

For rollback, stop webhook delivery, turn off the feature and disable the custom provider before reverting the app version. Keep the additive database migration and existing delivery audit. Telegram-only customers require the provider to sign in again. Never delete or overwrite identities as part of a code rollback.
