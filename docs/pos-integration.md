# Real POS adapter and hardware acceptance

TAPORA follows the fiscal POS. Payment authorization, fiscal recording, required printing and customer paper choices stay in the merchant's existing checkout. The current backend accepts non-fiscal digital copies. No vendor-specific connector or Soliq endpoint is configured. Begin with one vendor's supported finalized-sale export, after receiving its contract and the merchant's approval.

## Adapter design

```mermaid
flowchart LR
  POS[Vendor fiscal POS] -->|Finalizes sale and issues fiscal receipt| Fiscal[Original fiscal record]
  POS -->|Read-only finalized events| Adapter[Vendor adapter]
  Adapter -->|Persist sale and idempotency key| Queue[(Device outbox)]
  Queue -->|Authenticated synchronous delivery| API[TAPORA ingestion]
  API -->|Receipt ID after durable commit| Queue
  Queue -->|Exact receipt ID| Counter[Authenticated cashier]
  Counter -->|One-time QR or NFC pairing| Customer[Customer account]
```

- Translate a finalized vendor event into a versioned record with the adapter installation ID, stable POS sale reference, configured TAPORA terminal UUID, sale instant with offset, paid item quantities and unit prices, and payment method if known. Confirm unique reference scope across restarts and POS number resets. Represent money in integer tiyin. Compare VAT-inclusive amounts, discounts, rounding, voids, returns, split payments and weighted items with vendor fixtures before admitting those events. The pilot API accepts one payment method, whole-number quantities and exact line sums. Quarantine unsupported cases for reconciliation.
- Use a durable local transaction to record the stable sale ID, original normalized JSON and one generated idempotency key before acknowledging the source. Keep a unique key on terminal and external sale ID. Store the terminal credential in the OS credential store, protect local storage, and capture event offsets independently of network retries.
- Upload with the provisioned terminal bearer credential and original idempotency key. Treat `201` and exact `200` as committed. Retain payloads for network failures, timeouts, HTTP `429` and `503`, and retry with capped backoff and jitter. Pause for credential/branch incidents. Quarantine `409` and invalid source data for operator reconciliation. Use a single worker or a durable lease per terminal. [Offline ingestion](offline-ingestion.md)
- Carry the confirmed TAPORA receipt ID into the cashier's session to issue a five-minute handoff. Keep the selected transaction visible during checkout. A static NFC tag may open the blank `/pair` route. The cashier still supplies the per-sale secret, or an approved device transfers that sale's dynamic link. The receiving customer must authenticate and redeem once. The tag carries no API credential or cashier session.
- Use separate adapter installation credentials per terminal. Rotate them through operator provisioning. For a moved register, retire the old TAPORA terminal and enroll a new UUID in the new branch so historical sales remain in the original branch. Before rollout, document device replacement, clock synchronization, key revocation, software rollback and offline queue recovery.
- Compare fiscal POS totals against TAPORA by date and terminal, with separate exception totals for refunds and unresolved sales. Reconcile by original sale references. Only an approved provider can define the fiscal linkage, evidence, credentials and any regulatory submission.

## Field acceptance checklist

Record the vendor and POS version, firmware, branch and terminal, browser and OS version, network condition, result, and evidence ID for each case. Use synthetic test accounts and sanitized screenshots. Obtain sign-off from the merchant operator and pilot lead.

| Test | Required result |
| --- | --- |
| Cash and card sale, followed by refund | Fiscal POS completes and prints as usual. TAPORA copies integer amounts, original sale time and correct method. Reports attribute refunds to the correct local day |
| Split tender, discounts, weighted items and fiscal numbering reset | Supported mappings reconcile to vendor fixtures. Unsupported sales reach the exception queue with their original identity |
| Network loss, power loss before sync, commit with lost acknowledgement | Original checkout continues. The local queue survives. Replay returns the same TAPORA receipt ID and stock and audit counts reconcile |
| Two tills and two nearby phones | Each tap or scan stays bound to the selected sale. The other customer cannot read a private receipt |
| Current Android Chrome and iOS Safari | Camera QR works in bright and dim light, up close and at expected checkout distance. Check small screens, keyboard, zoom and download handling |
| Actual NFC tag or reader with Android and iOS | Record tag or reader model and OS capabilities. Test locked screen, wrong register, repeated taps, expired links and an intercepted or stale handoff. A simple tag opens only pairing |
| Terminal deactivation, credential rotation and moved till | Intake pauses for retired credentials. The existing fiscal POS still works. Re-enrollment and reconciliation preserve branch attribution |
| Slow mobile network, captive portal and airplane mode | Failure is legible, history remains private and retries preserve event identity. Cashiers can fall back to original fiscal receipt procedures |
| PDF, Excel, Tashkent time rollover and keyboard navigation | Exports open with Uzbek Latin and Cyrillic text and accurate values. Focus and reading order remain usable |
| Backups, operator incident and rollback | A restored environment passes sign-in, sale, claim and reconciliation checks. Support has a named escalation path |

Browser emulation can verify the checkout screens and HTTP pairing steps. Physical QR scanning, NFC behavior, the actual POS export format, and production connectivity require vendor and device testing.
