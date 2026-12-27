# TAPORA Phase 2 API for Antigravity

Phase 2 adds backend routes under `/api/v1`. The Phase 1 customer and cashier paths and response shapes still work. The repository's frontend workspaces are unchanged.

## Calling conventions

- Send a Supabase access token in `Authorization: Bearer <token>`. The Phase 2 routes require a human account. The existing receipt ingestion endpoint also accepts a terminal credential.
- Send JSON with `Content-Type: application/json`. Every Phase 2 `POST`, `PUT`, `PATCH` and `DELETE` requires `Idempotency-Key` with the [Phase 1 identifier format](api.md). The same actor, operation, tenant, key and normalized payload returns the same result. A changed resource or payload under that key returns `409 IDEMPOTENCY_CONFLICT`. Mutations return `{ id: UUID, replayed: boolean }`, with `201` for initial creates and `200` for changes and exact retries. Refetch the relevant resource or list after a mutation.
- All list endpoints marked **paged** accept `page` and `limit` from 1 to 99. Defaults are 1 and 30. The envelope is `{ items: [], page: number, limit: number, hasMore: boolean }`. Send plain decimal query parameters and omit unused filters.
- Use UUIDs in resource IDs. Dates are `YYYY-MM-DD`, instants are RFC 3339 with milliseconds and an explicit offset, and response instants use UTC. Calendar date filters use Asia/Tashkent and treat `from` as inclusive and `to` as exclusive.
- Monetary values are integer tiyin, with 100 tiyin per UZS. Sales and receipt entry fields and individual prices use JSON integers. Report, spending and ledger totals use decimal strings to preserve precision. All amounts in this phase refer to non-fiscal pilot records.
- The existing [error envelope and IP limits](api.md) apply. The Phase 2 rate limits also allow 60 writes and 12 file downloads per actor per minute. `401` indicates missing or invalid credentials, `403` an insufficient role or absent consent, `404` a missing or out-of-scope record, `409` a conflict, and `422` invalid input. Files have attachment names in `Content-Disposition` and use the same bearer authentication and no-store policy as JSON. Fetch the file as a blob in the authenticated frontend.

For example, an owner can load this week's sales anchored to June 10 using `GET /api/v1/business/<merchantId>/analytics?period=week&date=2026-06-10`.

## Sale ingestion additions

`POST /receipts/ingest` accepts optional `paymentMethod` and optional `items[].productId`. Values for payment are `UNKNOWN`, `CASH`, `CARD`, `TRANSFER`, `WALLET`, and `OTHER`. The pilot stores one method for the full transaction. Omitted methods and migrated receipts use `UNKNOWN`. Use the merchant's catalog UUID for `productId`; omitting it leaves the line uncataloged. TAPORA snapshots a verified comparable identity only when the product is mapped and sharing is enabled at ingestion. It records the authenticated staff member as the sale actor. Terminal sales and receipts from Phase 1 have an unassigned actor in analytics.

Keep the original idempotency key and payload for a retry. Phase 1 payloads remain compatible after migration. Inactive branches stop accepting sales and new handoffs. Previously recorded sales and valid handoffs remain available.

## Business routes

All paths below start with `/business/:merchantId`. Owners and managers can use these routes unless marked **owner only**. Cashier assignment grants ingestion and handoff access to the assigned branch. A null branch gives merchant-wide cashier access. Platform administrator status alone grants no merchant permissions.

| Method and path | Input | Result |
| --- | --- | --- |
| `GET /analytics` | Required `period` and `date`. Optional `storeId`, `cashierId` | Analytics object below |
| `GET /reports/sales` | Analytics query plus `format=pdf\|xlsx` | Downloadable sales report with summary, methods and products |
| `GET /branches` | Paged | `{id,name,active}` rows, including inactive branches |
| `POST /branches` | `{name,active?}`, active defaults true | Branch ID |
| `PATCH /branches/:id` | One or both of `{name,active}` | Branch ID |
| `GET /cashiers` | Paged | `{userId,storeId,role:"CASHIER"}` rows |
| `PUT /cashiers/:userId` | `{storeId:UUID\|null}` | Account ID. The account must exist in TAPORA. Existing owner and manager roles are protected |
| `DELETE /cashiers/:userId` | Empty body | Account ID. Revokes only the cashier role for the merchant |
| `GET /products` | Paged | `{id,merchantId,sku,name,listPriceTiyin,active,sharePrices,comparableId}` rows |
| `POST /products` | `{sku,name,listPriceTiyin,active?,sharePrices?}` | Product ID. Defaults are active and price sharing off. `sharePrices` also lists the product in the shop menu under a receipt |
| `PATCH /products/:id` | At least one product creation field | Product ID. Use `active:false` to retire a SKU |
| `GET /inventory` | Paged, optional `storeId`, `productId` | `{merchantId,storeId,productId,quantity}` rows |
| `GET /inventory/movements` | Paged, optional `storeId`, `productId` | `{id,merchantId,storeId,productId,delta,reason,createdAt}` rows |
| `POST /inventory/movements` | `{storeId,productId,delta,reason}` | Movement ID, atomically adjusts stock |
| `GET /refunds` | Paged, optional `receiptId` | `{id,merchantId,receiptId,externalRef,amountTiyin,reason,occurredAt,createdAt}` rows |
| `POST /refunds` | `{receiptId,externalRef,amountTiyin,reason,occurredAt}` | Refund ID |
| `GET /loyalty/program` | No input | Null or `{merchantId,enabled,spendUnitTiyin,pointsPerUnit,cashbackBps,simulated:true}` |
| `PUT /loyalty/program` | `{enabled,spendUnitTiyin,pointsPerUnit,cashbackBps}` | Merchant ID |
| `GET /offers` | Paged | All merchant offer records with `simulated:true` |
| `POST /offers` | `{title,description,startsAt,endsAt,active?}` | Offer ID. Defaults to a draft |
| `PATCH /offers/:id` | `{active}` | Offer ID |
| `GET /activity` | Paged | `{id,actorId,merchantId,action,resourceId,createdAt}` rows for Phase 2 merchant activity |
| `GET /telegram/settings` | No input | `{enabled,configured}` |
| `PUT /telegram/settings` | `{enabled}`, owner only | Merchant ID. Turning it off cancels pending deliveries |
| `GET /telegram/deliveries` | Paged | `{id,period,periodStart,state,createdAt,attemptedAt,completedAt}` rows. `periodStart` is a UTC-midnight encoding of the local calendar date |
| `POST /telegram/deliveries` | `{period,date}`, owner only | Delivery ID. Queues one aggregate snapshot per merchant, period and local start date |

### Sales analytics and data rules

Periods are `day`, `week` (Monday–Sunday), `month` and `year`. The anchor date selects the enclosing period. Period boundaries are computed in PostgreSQL using Asia/Tashkent. Gross revenue counts sales at sale time. Refund records count at refund time and use the original receipt's branch, actor and payment method. Net sales are gross revenue minus refunds for the period and can be negative. Average gross receipt rounds to the nearest tiyin, with half tiyin rounded up, and is zero when there are no sales. Product performance reports gross revenue and quantity. Amount-only refunds do not infer line allocations or returned quantities. Catalog products group by ID and uncataloged lines by exact name. The top 100 products are sorted by gross revenue.

```json
{
  "period": "day",
  "timezone": "Asia/Tashkent",
  "startDate": "2026-06-08",
  "endDateExclusive": "2026-06-09",
  "currency": "UZS",
  "revenueTiyin": "2300",
  "refundTiyin": "0",
  "netSalesTiyin": "2300",
  "transactionCount": 1,
  "refundCount": 0,
  "averageReceiptTiyin": "2300",
  "paymentMethods": [
    { "paymentMethod": "CARD", "transactionCount": 1, "refundCount": 0, "revenueTiyin": "2300", "refundTiyin": "0", "netSalesTiyin": "2300" }
  ],
  "products": [
    { "productId": null, "name": "Synthetic tea", "unitsSold": 1, "transactionCount": 1, "revenueTiyin": "2300" }
  ]
}
```

- Inventory reasons are `OPENING`, `RESTOCK`, `SALE`, `RETURN` and `CORRECTION`. The signed delta must be a nonzero integer from −1,000,000 to 1,000,000. Only active branches and products accept movements, and a movement cannot make stock negative. Record stock independently from receipt and refund ingestion to reconcile the existing POS workflow.
- Refund reasons are `RETURN`, `CANCELLED`, `PRICE_CORRECTION` and `OTHER`. A refund records a bookkeeping event after the sale. Cumulative refunds are capped at the original total. `externalRef` is unique per merchant. A new key cannot create a second refund with that reference.
- SKU and external references use the standard identifier format. Product names allow 160 characters, branch and offer titles allow 120, and offer descriptions allow 400. Input item prices, list prices and refunds are capped at 100,000,000,000 tiyin, with positive amounts required for refunds.
- A loyalty spend unit is at least 100 tiyin. The points-per-unit cap is 10,000. Cashback uses basis points from 0 to 10,000. It is a simulated liability calculation and does not credit funds or issue a payment.

## Customer routes

All paths below start with `/customer`. Own receipt, list, warranty, history, ledger and spending queries bind to the signed-in account. Shared receipt viewing uses its separate grant route.

| Method and path | Input | Result |
| --- | --- | --- |
| `POST /profile` | Empty body | Registers and returns the caller's TAPORA account UUID. Use it before a new account accepts a family invite or staff assignment |
| `GET /receipts` | Paged. Optional `q`, `from`, `to`, `merchantId`, `categoryId`, `paymentMethod` | Receipt summaries. `q` is a case-insensitive substring search of sale reference, store, merchant or item name |
| `GET /receipts/:id` | Owned receipt ID | Summary plus `refundTiyin`, `netTiyin` and itemized lines |
| `GET /receipts/:id/pdf` | Owned receipt ID | Itemized PDF of the original non-fiscal sale |
| `GET /categories` | Paged | Own `{id,name}` categories |
| `POST /categories` | `{name}` up to 80 characters | Category ID |
| `PUT /receipts/:id/category` | `{categoryId:UUID\|null}` | Receipt ID. Null clears the category |
| `GET /spending` | `from`, `to`, up to 366 days | Spending object below |
| `GET /warranties` | Paged | `{id,receiptId,position,expiresOn,details}` rows, nearest expiry first |
| `POST /warranties` | `{receiptId,position,expiresOn,details?}` | Warranty ID. One user-entered record per owned receipt line |
| `PATCH /warranties/:id` | `{expiresOn?,details?}`, at least one field | Warranty ID. Null clears details |
| `DELETE /warranties/:id` | Empty body | Deleted warranty ID |
| `GET /shopping-lists` | Paged | `{id,name,createdAt,itemCount}` rows |
| `POST /shopping-lists` | `{name}` up to 100 characters | Shopping-list ID |
| `PATCH /shopping-lists/:id` | `{name}` | Shopping-list ID |
| `DELETE /shopping-lists/:id` | Empty body | Removed list ID. Removes its items in the same transaction |
| `GET /shopping-lists/:listId/items` | Paged | `{id,name,quantity,checked}` rows |
| `POST /shopping-lists/:listId/items` | `{name,quantity,checked?}`, unchecked by default | Item ID |
| `PATCH /shopping-lists/:listId/items/:id` | At least one of `{name,quantity,checked}` | Item ID |
| `DELETE /shopping-lists/:listId/items/:id` | Empty body | Deleted item ID |
| `GET /family-shares` | Paged | `{id,direction,accountId,state,expiresAt,createdAt,receiptId?}` rows. Only the sender sees `receiptId` here |
| `POST /family-shares` | `{receiptId,recipientId}` | 30-day pending invitation ID |
| `POST /family-shares/:id/decision` | `{accept:boolean}`, recipient only | Invitation ID. Decline or accept an unexpired pending invite |
| `DELETE /family-shares/:id` | Empty body. Sender or recipient | Revoked invitation ID |
| `GET /family-shares/:id/receipt` | Recipient with an unexpired accepted grant | Same itemized projection as the Phase 1 receipt response |
| `GET /price-history` | Paged, required `productId` | `{receiptId,position,name,quantity,unitPriceTiyin,merchantName,occurredAt}` rows from own purchases of that SKU |
| `GET /comparables` | Paged, optional `gtin` | Verified `{id,gtin,name,packageLabel,verifiedAt}` identities |
| `GET /comparables/:id/prices` | Verified comparable ID | Aggregate quote object below |
| `GET /loyalty` | Paged ledger entries | `{simulated:true,balances:[{merchantId,merchantName,points,cashbackTiyin}],entries:<page>}` |
| `POST /loyalty/receipts/:id/accrual` | Empty body. Claimed receipt with active merchant program | Award ID. One award per receipt |
| `GET /offers` | Paged | Currently active pilot offers with `simulated:true` |
| `GET /paper-savings` | None | Digital receipt count and hypothetical paper estimate below |
| `GET /assistant/consent` | None | `{enabled,updatedAt,providerConnected:false}` |
| `PUT /assistant/consent` | `{enabled}` | Caller account ID |
| `GET /assistant/context` | `month=YYYY-MM-01`, explicit opt-in required | `{month,timezone,currency,providerConnected:false,summary:null\|{receiptCount,netSpendingTiyin}}` |

A receipt summary has `id,merchantId,merchantName,storeName,currency,isFiscal,occurredAt,paymentMethod,totalTiyin,category`. Category is null or `{id,name}`. Itemized lines have `position,name,quantity,productId,comparableId,unitPriceTiyin,lineTotalTiyin`. Product and comparable IDs are nullable. Refunds in the detail affect the derived net value. The PDF lists the original sale and identifies it as a non-fiscal copy.

Spending returns `{from,to,timezone,currency,receiptCount,grossTiyin,refundTiyin,netTiyin,categories}`. Each category has `{categoryId,name,receiptCount,grossTiyin,refundTiyin,netTiyin}` with null ID and name for uncategorized receipts. It includes refunds recorded to date against purchases in the selected date range.

Warranty details allow 300 characters. Shopping-list items have a name up to 160 characters and a quantity of 1–10,000. Warranty dates and notes are customer-entered tracking data.

To invite a family member, first exchange the account UUID from `GET /me` through a trusted channel. The recipient explicitly accepts one receipt at a time. States are `PENDING`, `ACCEPTED`, `DECLINED`, and `REVOKED`; expiration also denies access. Grants never add the receipt to the recipient's history, spending, PDF downloads, loyalty or paper counts.

A comparable quote has `{product,currency,basis:"PILOT_RECEIPT_OBSERVATIONS",windowDays:30,minimumReceipts:3,stores}`. A store row has `{storeId,storeName,merchantName,minUnitPriceTiyin,maxUnitPriceTiyin,receiptCount,lastObservedDate}`. Comparisons need a verified GTIN and pack, current merchant opt-in and three distinct eligible receipt observations per store. The backend shows the observed range, with no receipt IDs or customer data. These are historical pilot observations. Availability and current merchant prices require a future feed.

Ledger entries have `{id,merchantId,receiptId,kind,occurredAt,pointsDelta,cashbackDeltaTiyin}`. Kinds are `EARN` and `REFUND_REVERSAL`. Accrual snapshots current program terms and uses net receipt value at award time. Points are earned per complete spend unit. Cashback rounds down to whole tiyin. Later refunds adjust both from the saved terms. Display cashback as a simulation. No balance is redeemable.

Offer rows have `{id,merchantId,title,description,startsAt,endsAt,active,simulated}`, with `merchantName` in the customer listing. Paper estimates return `{digitalReceiptCount,potentialPaperLengthMm,potentialPaperAreaMm2,actualPaperSavedMm:null,assumption}`. The model assumes one optional 150 × 58 mm paper copy per claimed digital receipt. It cannot establish whether the merchant actually printed a copy. Existing fiscal printing continues.

## Verified comparable administration

The platform admin endpoints below have the same mutation conventions. They record operator verification and mapping, with no automatic identity or pack inference from product names.

| Method and path | Input | Result |
| --- | --- | --- |
| `POST /admin/advanced/comparables` | `{gtin,name,packageLabel}`. GTIN must pass its check digit and is normalized to 14 characters | Verified comparable ID |
| `PUT /admin/advanced/products/:id/comparable` | `{comparableId:UUID\|null}` | Mapped catalog product ID. Remapping or clearing removes observations from the previous mapping from comparison |

Cashback funding, payment transfers, fiscal integration, partner fulfillment, and live inventory or price feeds require separate integrations. The optional Telegram worker and AI integration boundary are documented in [Phase 2 operations](phase2-operations.md).
