# Retail pilot API

All paths below are relative to `/api/v1`. Use the canonical HTTPS origin and leave caching disabled. JSON writes with a body require `Content-Type: application/json`. Human calls accept a Supabase bearer access token. Agent calls continue using the terminal credential and the existing ingestion schema. See [existing contracts](api.md) and [Telegram operations](telegram.md).

## Workspaces

| Workspace | Server policy |
| --- | --- |
| Customer | Guest cookie for one receipt after in-person confirmation. Wallet actions require an authenticated customer. Telegram OTP and email sign-in continue to work. |
| Business | Supabase-verified email to apply. An approved or existing merchant membership controls access. A contact phone on an application is unverified. |
| Cashier | Accepted single-use invitation for a verified email and an active branch, or an existing membership. Legacy merchant-wide cashier memberships are preserved. |
| POS Agent | A credential issued by an MFA-verified Super Admin and bound to one active terminal. Rotation immediately invalidates the old key. |
| Super Admin | Operator-provisioned `User.isAdmin` plus verified email and Supabase AAL2. There is no Super Admin signup or role grant endpoint. Telegram sessions cannot access staff routes. |

User suspension blocks Auth-derived API access and Telegram receipt delivery. Merchant suspension blocks staff and agent operations for that merchant. Previously saved receipts remain available to their owners.

## Checkout

`GET /staff/terminals/:id/products` returns up to 100 active catalog entries as `{id,name,sku,listPriceTiyin}[]`. It uses the same active branch, tenant and staff checks as receipt ingestion. The response excludes inventory balances and business-management fields. A disallowed or inactive terminal returns `404 NOT_FOUND`.

The cashier stores the exact sale body and idempotency key in the browser outbox before submitting. After an interrupted acknowledgement, retry the pending sale or use **Sync Outbox** after reopening the workspace. The queue retains rejected sales with their reason for reconciliation with the fiscal POS. A browser that cannot write to its local outbox does not submit the sale.


1. Ingest and retain the existing `receiptId`. To start, staff send `POST /staff/receipts/:receiptId/pairings` with no body. The server returns `201 {id,state,expiresAt,code,nfcUrl,qrUrl,qrImage}`. State starts at `WAITING`. Starting again cancels any incomplete active pairing for that receipt and revokes legacy links for it. Use this endpoint only on an explicit cashier action.
2. Program the terminal's `nfcUrl` once. It is `/tap/{terminalPublicId}`, where the ID is separate from the internal terminal ID and remains stable across sales or agent credential changes. The page connects by itself when the till has exactly one open sale. With no open sale it offers a retry, and with several it asks for that sale's 12-character uppercase hexadecimal checkout code. The QR for the same pairing opens `/handoff#code=…` and prefills the code. A public terminal ID grants no receipt access.
3. The customer sends `POST /handoffs/connect` with `{code,terminalPublicId?}`, or with only `{terminalPublicId}` after a tap. Supply the terminal ID on the NFC page. A tap without a code connects only to the till's single open sale. It never picks between sales, and staff must still confirm the phone's code before any receipt data is returned. Taps can use 8 of a sale's 16 connections, so repeated taps cannot block a customer who has the code. QR uses the one-time sale code carried in its fragment. The server returns `201 {id,state,expiresAt,checkCode}` and a host-bound, HttpOnly, SameSite=Strict cookie scoped to `/api/v1/handoffs/{id}`. HTTPS cookies also use Secure. Immediately replace the URL with `/handoff/{id}`. The ID can be used in redirects. It cannot authenticate a request.
4. Display the eight-digit `checkCode` on the customer's device. Staff use `GET /staff/pairings/:id` for `{id,state,expiresAt,telegramDelivery?}`. The control must ask staff to read the code from the customer's phone in front of them. Staff send `POST /staff/pairings/:id/confirm {checkCode}` to select that browser. `POST /staff/pairings/:id/cancel` cancels a pending or confirmed handoff. These staff writes return the new status. Both QR and NFC use this confirmation step.
5. The selected browser polls `GET /handoffs/:id/status`, returning `{id,state,expiresAt,checkCode}`. On confirmation, send `POST /handoffs/:id/complete` with no body. Provide a verified bearer token if a customer already has a session. The server atomically completes the handoff and returns `{receiptId,saved,guestUntil}`. A transient failure can be retried from that same browser. A successful guest completion lasts 30 minutes. It cannot be extended by retrying.
6. The guest reads `GET /handoffs/:id/receipt` and downloads `GET /handoffs/:id/pdf?lang=uz, ru, or en` (optional language, default English). Both require the browser cookie, and the PDF response is an attachment. The receipt includes `{id,merchantName,storeName,occurredAt,currency,isFiscal,totalTiyin,items}`, with each line `{position,name,quantity,unitPriceTiyin,lineTotalTiyin}`. Values are in integer tiyin, `currency` is `UZS`, and `isFiscal` is always `false`.
7. The optional wallet action opens `/handoff/{id}/save`. After login, call the same completion endpoint with the same browser cookie and the bearer token. On success, navigate to `/receipt/{receiptId}`. Guest reads end after wallet save. Existing wallet authorization, Socket.IO updates and opted-in receipt notices apply. A later save attempt is accepted only for the original wallet owner and cannot transfer ownership.

Staff states are `WAITING → CONNECTED → CONFIRMED → COMPLETED`. An incomplete session expires after three minutes or ends when cancelled. Nonselected browsers cannot obtain the receipt. The completed staff state may include `telegramDelivery` when the Telegram integration is enabled. Values are `NOT_REQUESTED`, `PENDING`, `SENDING`, `SENT`, `FAILED`, `UNKNOWN` and `CANCELLED`. `SENT` is the existing bot transport's provider acknowledgment. `UNKNOWN` is not success.

Status polling uses a separate shared-IP budget from sale and confirmation requests. A still-valid guest handoff can complete if optional Supabase authentication is unavailable.

The checkout code is untrusted until staff confirm the visible device code. A copied checkout code alone can create another pending connection, but it cannot read the receipt or displace an approved connection. The approved browser cookie is a bearer capability and must be protected like a sign-in cookie. Clear site data to relinquish guest access on a shared device. Copying a live browser's cookies defeats device possession and is outside the pilot's web trust boundary.

### Checkout errors

| Status | Code | UI action |
| --- | --- | --- |
| 404 | `PAIRING_NOT_FOUND` | Invalid code, out-of-scope pairing, missing cookie or wrong terminal. Ask for the selected sale's code. |
| 404 | `NOT_FOUND` | Receipt is outside the guest scope or guest access expired. |
| 409 | `NO_OPEN_SALE` | Tap arrived before the cashier opened a sale. Offer a retry and manual code entry. |
| 409 | `SALE_CODE_REQUIRED` | The till has several open sales or too many taps. Show the code form. |
| 409 | `PAIRING_NOT_CONFIRMED` | Continue waiting for the cashier. |
| 409 | `ALREADY_CLAIMED` | Sale already completed or saved. Keep the existing receipt. |
| 409 | `HANDOFF_CONFLICT` | An existing guest pairing prevents issuing a legacy link. |
| 410 | `PAIRING_UNAVAILABLE` | Session expired, was cancelled, or belongs to another browser or wallet owner. |
| 403 | `FORBIDDEN` | Bad browser origin or insufficient privileges. |
| 422 | `INVALID_INPUT` | Check fields, including exact code format. |
| 429 | `RATE_LIMITED` | Honor `Retry-After`. |

Legacy authenticated `/claims` and staff `/handoff` links remain supported during migration. New cashier UI must use the paired flow.

## Business and staff

| Endpoint | Request | Success |
| --- | --- | --- |
| `GET /onboarding/application` | Verified email bearer | `200` own application or `null`. |
| `POST /onboarding/application` | `{fullName,phone,businessName,stir,branchName,details}` | `201` pending application. A rejected application can be edited and resubmitted. |
| `POST /business/:merchantId/cashier-invitations` | Owner/manager, `{email,storeId}` | `201 {id,url,expiresAt}`. The one-time fragment must go to the verified email holder by an approved private channel. The API does not send email. |
| `DELETE /business/:merchantId/cashier-invitations/:id` | Owner/manager | `204` revokes an unused invitation. |
| `POST /onboarding/staff-invitations/accept` | Matching verified email, `{token}` | `200 {merchantId,storeId,role:"CASHIER"}`. |
| `PUT /business/:merchantId/cashiers/:userId` | Owner/manager, `{storeId}`, existing idempotency key | Reassigns an existing cashier to an active branch. |
| `DELETE /business/:merchantId/cashiers/:userId` | Owner/manager and idempotency key | Revokes the membership and outstanding invitations associated with the account. |

A business application adds `{id,userId,merchantId,state,createdAt,reviewedAt}` to the input fields. STIR is exactly nine digits. Name fields allow 2–120 characters, details 5–1200 characters, and phone 7–24 characters with at least seven digits. The server does not verify the contact phone or STIR registry. Review must confirm the business details independently. States are `PENDING → APPROVED | REJECTED`, then `APPROVED ↔ SUSPENDED`. New invitations expire after 24 hours and are invalid after use, revocation or business suspension. A new invite revokes outstanding invitations for that email in the same merchant.

## Admin API

Every endpoint under `/admin`, including existing audit, product verification and Telegram campaigns, requires an AAL2 session. `GET /me` exposes `adminMfa` for UI gating. The server rejects AAL1 admin actions with `403 MFA_REQUIRED`; nonadmins receive `403 FORBIDDEN`.

New endpoints below are under `/admin/pilot`. List responses use the existing `{items,page,limit,hasMore}` pagination envelope. IDs are UUIDs. All timestamps are UTC ISO strings.

| Endpoint | Fields and response |
| --- | --- |
| `GET /stats` | `{merchants,branches,terminals,users,receipts,pendingApplications}` |
| `GET /applications?state=PENDING` | Application list, optional state filter |
| `POST /applications/:id/review` | `{decision: "APPROVED" or "REJECTED"}` → application. Approval provisions the merchant, initial branch and owner in one transaction. |
| `GET /merchants`, `PATCH /merchants/:id` | Merchant list or update `{name?,suspended?}` |
| `GET /merchants/:id/branches`, `POST /merchants/:id/branches`, `PATCH /branches/:id` | Branch list, `{name}` → 201 branch, `{name?,active?}` → branch |
| `GET /terminals?merchantId=…`, `POST /terminals`, `PATCH /terminals/:id` | Terminal list, `{merchantId,storeId,name}` → 201 terminal, `{name?,active?}` → terminal |
| `POST /terminals/:id/agent`, `DELETE /terminals/:id/agent` | 201 `{terminal,credential}` for issue or rotation, 204 for revocation |
| `GET /users`, `PATCH /users/:id` | Users and memberships, or `{suspended}` → user |
| `PATCH /merchants/:merchantId/staff/:id` | `{role:"MANAGER"}` promotes an existing eligible staff member, 204 |
| `DELETE /merchants/:merchantId/staff/:id` | Revokes a manager or cashier, 204 |
| `GET /security-events` | Append-only administrative and security audit entries |

Terminal response `{id,publicId,merchantId,storeId,name,active}` excludes credentials. Only issuance returns the plaintext credential. Transfer it using an approved secret channel. If the response is lost, rotate again. The POS Agent sends the new key without changing pending sale IDs or idempotency keys. Existing ingestion conflict and retry behavior is unchanged.

New common permissions errors include `403 VERIFIED_IDENTITY_REQUIRED`, `403 ACCOUNT_SUSPENDED`, `404 NOT_FOUND` for an inaccessible invitation or resource, `409 CONFLICT` for a duplicate application, business registration or membership, and `410 INVITATION_UNAVAILABLE` for expired, used or revoked invitations.
