# Tapora Market demonstration

The presentation uses a real HTTPS application and a permanent terminal URL. All prices, payments and receipts are fictional. The demo process serves the catalog and receipt pages at `/demo-pos` and listens for receipt operations at `/api/demo-pos`. It has no connection to Tapora's production database, Supabase Auth, Telegram, fiscal POS, loyalty or reporting systems.

The isolated server stores demo receipts, approved handoffs and metrics in bounded memory for each presenter session. A session lasts four hours and permits 120 synthetic sales. One process is required. A restart clears the demo state. Reset clears the current presenter's sales, metrics and guest links. Expired and reset sessions leave other sessions untouched. No Prisma migrations or seed credentials are involved.

## Run locally

From the repository root with Node.js from `.nvmrc`:

```sh
npm ci
npm run db:generate
npm run build -w @tapora/shared
npm run build -w @tapora/server
npm run build -w @tapora/demo-pos
node --input-type=module -e 'import { randomBytes } from "node:crypto"; import { writeFileSync } from "node:fs"; writeFileSync(".env.demo", "DEMO_POS_ORIGIN=http://localhost:3000\nDEMO_POS_OPERATOR_KEY=" + randomBytes(32).toString("base64url") + "\n", { flag: "wx", mode: 0o600 });'
npm run demo:start
```

Open `http://localhost:3000/demo-pos`. Copy the randomly generated `DEMO_POS_OPERATOR_KEY` privately from `.env.demo` into the presenter unlock form. The file is ignored by Git. The loopback setup is for local testing. A phone needs a publicly reachable HTTPS origin.

## Deploy the isolated demo after approval

`render.demo-pos.yaml` describes a separate free-tier-compatible web service with a manual deploy trigger. Its build compiles the existing shared package, server and demo Vite workspace. Its start command runs the demo process and its health check is `/healthz`. Use the approved branch and configure these server-side variables in Render:

| Variable | Setting |
| --- | --- |
| `DEMO_POS_ORIGIN` | Exact HTTPS origin assigned to the demo service, with no path or trailing slash. |
| `DEMO_POS_OPERATOR_KEY` | New random 32-byte base64url key. Share privately with the presenter only. |
| `DEMO_POS_TRUST_PROXY` | `1` behind Render's one trusted incoming proxy hop. |

Use one instance. Free hosts may sleep or restart. Warm the demo before the event, confirm `/healthz` and program the tag after the HTTPS origin is stable. Keep production on its existing Render service.

### NTAG213 URL

For the prepared Render service name, the NDEF **URI** record is:

```text
https://tapora-demo-market.onrender.com/demo-pos/tap/demo-terminal
```

That hostname becomes available after the service is approved and deployed. If Render assigns a different origin, use the exact NFC URL displayed in the presenter’s delivery screen. The terminal path stays `/demo-pos/tap/demo-terminal`. Write that URI once with an external NFC writing app. Leave the tag rewritable during rehearsal. An iPhone reads the URI through the OS and opens the page in Safari. Chrome on compatible Android devices can open the same URI. The browser never needs Web NFC write access.

## Present in 30–60 seconds

1. Open the presenter page in advance. Add two products and select **Checkout**. Unlock the register with the demo key at the start of the event.
2. Select Cash, Bank card or QR payment and choose **Simulate payment**. Tapora calculates prices server-side and creates the demo receipt.
3. Select **Send via NFC**. Tap the permanent tag with the phone. With exactly one active demo handoff, the phone connects automatically. If there is no unique active handoff, enter the checkout code shown at the register. As a fallback, scan the visible QR code, which prefills the same checkout code.
4. On the phone, if necessary choose **Connect for receipt**, then show the device's eight-digit confirmation code to the cashier. The cashier compares the displayed code with the phone in front of them and selects **Confirm phone**.
5. The approved phone fetches the itemized receipt. The cashier screen reports receipt delivery after the backend records the claim. Open the PDF if useful.
6. Select **Start new demo** for another sale. **Demo activity** shows actual counts for this session. The paper estimate counts one simulated sheet per delivery. The timing starts when the cashier issues the handoff and ends when the phone claims it.

The QR and NFC channels share a three-minute pairing. A cancelled or expired pairing can be reissued for the same receipt. A browser proof grants read-only access to the claimed receipt for up to 30 minutes within a live presenter session. NFC metrics identify requests from the terminal URL. A browser cannot distinguish a physical tap from manually opening the same URL.

## Verify

```sh
npm run lint
npm run typecheck
npm run build
node --import tsx --test server/test/demo-market.test.ts
npx playwright install chromium webkit
node scripts/demo-pos-browser.mjs
```

The browser suite exercises the real local server with synthetic payments and visits both NFC and QR URLs. For the hardware rehearsal, scan one sale with an iPhone and the NTAG213, confirm the correct handset, download its PDF, then make a second sale without rewriting the tag. Also scan a QR fallback, test an expired pairing and confirm that a second phone cannot retrieve the selected guest's receipt. Hardware acceptance requires both physical NFC and smartphone camera checks on the deployed HTTPS origin.
