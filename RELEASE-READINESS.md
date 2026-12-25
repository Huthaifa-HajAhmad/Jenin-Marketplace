# Jenin Marketplace release readiness

The local build passed all 11 scenarios in [the MVP scope](06-mvp-scope.md). **Real-money launch remains on hold.** These results cover simulated transactions and browser tests. They provide no evidence of real courier performance, payment processing or shop capacity.

## Pilot options with no new spending

Keep the app on the existing computer for private development. The server stores both the SQLite database and uploaded photos on disk. [Render Free](https://render.com/docs/free) loses these files on restart or deployment. [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) includes persistent storage, but Oracle can reclaim idle machines and [card verification can place a temporary hold](https://www.oracle.com/cloud/free/faq/). No hosted installation is approved.

Evaluate WhatsApp first for verification and essential alerts, following [the phone verification plan](09-research-and-validation.md#phone-verification-feasibility). Keep ordinary alerts in the app and prioritize push notifications. [Meta pricing](https://business.whatsapp.com/products/platform-pricing) separates authentication codes from free service messages. No free outbound code rate is confirmed.

For a user-initiated WhatsApp check, the participant would send a one-time reference from the number entered at sign-in. Confirm that this use is permitted. Require a trusted incoming message with a matching sender number and an unused, unexpired reference tied to the invitation and sign-in attempt. Opening a link or providing a screenshot cannot complete verification. [WhatsApp may hide phone numbers](https://www.twilio.com/docs/whatsapp/key-concepts). If only an account identifier arrives, leave the number unverified.

For users without WhatsApp, the existing Android phone can run [SMSGate locally](https://docs.sms-gate.app/getting-started/local-server/). The [software is free](https://docs.sms-gate.app/pricing/). Confirm permission for automated traffic and zero additional carrier charges before sending any messages. [Firebase verification SMS](https://firebase.google.com/docs/auth/limits) requires a billing plan.

Keep shop cash and online checkout in scope. The Palestinian Monetary Authority describes [commission-free iBURAQ transfers](https://www.pma.ps/iburaq) and [QR Quick merchant payments](https://www.pma.ps/qr-quick). Confirm merchant fees, marketplace collection, payment confirmation, refunds and payouts with a participating institution. [Bank of Palestine's card gateway](https://www.bankofpalestine.com/ar/business/electronic-services/payment-gateway) lists a 2.5% fee. [Lahza test payments](https://docs.lahza.io/payments/test-payments) are for development only.

Use the [Arabic enquiry templates](Phase-2/07-provider-enquiries-ar.md) for written confirmation. An unknown charge remains unresolved.

## Local staff confirmation build

This is a local development build. It records staff decisions. It cannot retrieve a WhatsApp sender, check a bank balance, move funds or verify an online payment automatically. Keep production closed pending provider approval, a verified no-cost phone alternative, payment and refund arrangements, and hosting.

Use a separate test directory. These PowerShell settings enable both staff sign-in and staff receipts. The sample number below is for testing the link format only. Do not open or send the message.

```powershell
$env:DATA_DIR = Join-Path $env:LOCALAPPDATA ("JeninStaffTest-" + [guid]::NewGuid())
Write-Output $env:DATA_DIR
$env:INVITE_ONLY = 'true'
$env:DEV_OTP_VISIBLE = 'false'
$env:STAFF_WHATSAPP = '970599111222'
pnpm.cmd build
pnpm.cmd seed
pnpm.cmd invite issue http://127.0.0.1:3001
pnpm.cmd start
```

1. Open the link locally with the sample administrator number `+970599000001`. The seed command creates this account in the empty test directory. An invitation alone grants no administrative privileges. Copy the displayed reference for this offline test. The browser holds a separate secret in a cookie that scripts cannot read.
2. In another terminal in the project, set the same DATA_DIR and run `pnpm.cmd confirm-phone`. Enter the reference and matching test number. Finish sign-in in the original browser. Requests expire after 30 minutes. Five requests per phone or unused invitation are allowed in ten minutes.
3. For any future approved use, staff must read the reference and actual sender number directly from the incoming message on the shop device. Reject forwarded references, hidden numbers, screenshots and mismatches. Local numbers default to +970. If WhatsApp shows +972, enter the full international number at sign-in. The system keeps these account identities separate. If the participant lacks WhatsApp, require an independently verified alternative before confirming. A typed number alone proves nothing.
4. For local payment tests, use sample receipts only. Staff select cash or electronic payment, enter the exact amount and reference, and confirm the evidence. Electronic confirmation requires the bank's own record of the payment for that order. A buyer screenshot is insufficient. The form records collection at handover. It does not initiate online checkout. Refunds and seller payouts require separate references.

## Individual pilot invitations

For the older visible-code test, use a separate data directory and a fresh terminal without STAFF_WHATSAPP. Local development defaults to open browsing.

```powershell
$env:DATA_DIR = Join-Path $env:LOCALAPPDATA 'JeninInviteTest'
$env:INVITE_ONLY = 'true'
$env:DEV_OTP_VISIBLE = 'true'
pnpm.cmd build
pnpm.cmd invite issue http://127.0.0.1:3001
pnpm.cmd start
```

Keep the removal ID and share only the link privately. The first person to complete phone verification with the link claims it. A forwarded, unused link can be claimed by its recipient. Unused links remain valid until revoked. Members can return through ordinary phone sign-in. To remove access, run `pnpm.cmd invite revoke <ID>` with the same DATA_DIR. This also ends active sessions. Restart the server with the same invite setting every time.

Use test numbers only. The development sign-in screen displays the code, so this test cannot prove phone ownership. The server accepts only local addresses while it uses development codes. Never forward it through a public proxy or tunnel. Production requires invite mode, real phone verification and confirmed payment handling.

Each existing staff or administrator account also needs its own link. Sign in with its test phone number to claim the link. Claiming an invitation never grants staff privileges. Removing an invitation signs the participant out, so they can no longer use self-service account deletion. Operators can locate an invitation ID or status with `pnpm.cmd invite lookup <phone>` (keeping `+970` and `+972` distinct) and process a verified deletion request for a revoked non-staff user with `pnpm.cmd invite delete-user <phone> --confirm` using the same `DATA_DIR`. Both `confirm-cli` and `invite-cli` print the resolved `DATA_DIR` and warn when it falls back to `data`.

## Security hardening and audit updates (Migration 11)

- **Phone verification (`DV-35`):** In `STAFF_WHATSAPP` mode, uninvited or revoked callers receive a uniform HTTP 200 response shape with no database write (preventing member enumeration), per-client and per-`(client, phone)` rate limits block quota exhaustion, and returning-member challenges match by `browserProof` hash (preventing in-flight challenge hijacking). Staff confirmations are recorded in an append-only `phone_confirmation_audit` table that survives auth purge (and redacts `phone_e164` when an account is deleted). `confirm-cli` prompts for optional operator name and short note. Hash comparison uses `timingSafeEqual`, and cookie clearing sets `Secure` on HTTPS requests.
- **Staff receipts (`DV-36`):** Receipt references are normalized before validation and deduplication (stripping invisible bidi/zero-width marks, converting Arabic/Persian digits, collapsing whitespace, and checking case-folded whitespace-stripped `receipt_key` values across `financial_operations` and `cash_collection_events`). `cash_collection_events.payment_channel` records `cash` or `bank`. Idempotency hashes sort object keys recursively. Order handover exposes a custodian selector defaulting to `shop` for bank payments, and `payment-review` enforces `cash:`/`bank:` formatting when `staffReceipts` is active.

## Orders, sign-in and records (Migrations 16 to 18)

- **Sign-in confirmation:** The visitor's WhatsApp message carries a 5-digit code. Staff need the last 4 digits of the real sender and that code; from the opened WhatsApp link the 4 digits are enough. The staff page never shows the code. Only an administrator can confirm an administrator's number. Members and strangers meet the same request limits, so a limit never reveals who is a member.
- **Closing unpaid orders:** `POST /api/admin/orders/:id/close` returns the item to sale and records no money. A paid order can only end through a refund.
- **Database rules (Migration 18):** SQLite itself refuses an unknown order status, the reopening of a finished order, and any change to or deletion of ledger and cash records. Correct a mistake with a new, opposite record.
- **Collection reminders:** Hourly maintenance sends the reminders of days 3, 5 and 6 for shop pickups. Nobody has to press a button.
- **Interrupted payments:** A payment that was still running when the server stopped appears in **دفعات تحتاج إلى مراجعة** after the next start.
- **Logs:** A failure is logged with its error name, code and place in the source, never its message, because a message can contain personal data.
- **Courier cash after the update:** Money that couriers collected before this version appears as not yet received. Confirm each amount once in `/admin`.

## Hosting, domain, and live-pilot readiness (DV-37)

**Invite-only pilot code blockers are dissolved.** The server now starts cleanly with `NODE_ENV=production` and `HOST=0.0.0.0` when configured with `STAFF_WHATSAPP`, `INVITE_ONLY=true`, `PILOT_PAYMENTS` (`cash_only` recommended at ₪0), `ADMIN_PHONE`, absolute `DATA_DIR`, and HTTPS `TRUSTED_ORIGINS` (including free provider subdomains such as `*.up.railway.app`). Operators can confirm WhatsApp references, incoming voice calls, or in-shop checks and manage invitations (issue, lookup, revoke, delete revoked users) directly from `/admin` on a phone — no SSH or local SQLite access needed once the main admin's password is set.

| Item | Status | Gap / Next Check |
| --- | --- | --- |
| **Enzonic Deploy Free** (`DV-39`) | Ruled out | Multi-runner split (`runner-na-2`/`runner-na-4`) with separate local DBs, temp DB wiped on redeploy, `./data` failed with `ENOENT`. |
| **Railway Free** (`DV-38`) | Ready to deploy via `Dockerfile` | Trial passed HTTPS, SQLite/image persistence across restart/redeploy, and manual SSH backup/restore (~60 MB probe RAM, 33.4 MB volume, no card). Built-in backups require Pro. Re-test on permanent Free after the 30-day Trial ends (~Jan 19, 2027): sleep/wake, actual monthly credit draw, SSH backup access, and commercial suitability. Keep photos within 0.5 GB volume or add a Railway Bucket / Supabase Storage adapter (7 files). |
| **Other ₪0 no-card hosts** | No viable match | Deep search ruled out ClawCloud Run (shut down June 2026), Zeabur (shutting down Dec 31, 2026), Render/Koyeb/SnapDeploy/Leapcell (ephemeral disk), Alwaysdata (non-commercial, 100 MB), Serv00/CT8 (FreeBSD native risk, non-profit), Wispbyte (no built-in HTTPS proxy), Oracle/GCP/Fly/Northflank/R2 (card required), and AWS Free Plan (6-month expiry). |
| **Fallback budget** | ~$5/month | If free-tier sleep, manual backups, or commercial-use terms block the live pilot, a single-node ~$5/mo VPS or paid plan removes these limits with zero database rewrite. |
| **Domain** | Dissolved for pilot | Free HTTPS provider subdomain (e.g., `*.up.railway.app`) satisfies `TRUSTED_ORIGINS` at ₪0. A `.ps` domain quote from Paltel (`Phase-2/07-provider-enquiries-ar.md`) is optional for a later public brand. |
| **Phone verification** | Dissolved for pilot (`₪0`) | `STAFF_WHATSAPP` uses a normal user-sent `wa.me` chat message read by the operator on the shop phone (no Meta API). Non-WhatsApp invitees verify via an ordinary incoming voice call (`tel:` link) or in person at the shop — no automated SMS needed. Confirmation happens from `/admin` on a phone (or `confirm-cli.ts`). |
| **Payments & shop custody** | Configurable (`PILOT_PAYMENTS`) | Start with `PILOT_PAYMENTS=cash_only` (blocks `bank:` receipts and `bank_transfer` payout selection until Housing Bank confirms third-party electronic funds) or `rehearsal` for zero-money dry runs. Keep colleague shop authorization and refund funding clear before real transactions. |
| **Registration & privacy** | Open for public/commercial scale | Business registration, tax, retention/deletion reconciliation across backups, and courier terms remain items to confirm before opening beyond a small invited pilot. |

## Repeat the checks

The verified environment used Node.js 22.24.0 and pnpm 12.29.0. On a fresh machine, install dependencies with `pnpm.cmd install --frozen-lockfile` and the browsers with `pnpm.cmd exec playwright install chromium firefox webkit`. Run these commands from the project root in order.

```powershell
pnpm.cmd typecheck
pnpm.cmd lint
pnpm.cmd test
pnpm.cmd build
pnpm.cmd test:mobile
```

The verified run passed type checking, lint, 450 tests across 78 files, the client and server build, and the cross-browser mobile suite (72 tests across Chromium, Firefox, and WebKit). The mobile suite starts the built server on a local port with a temporary database and uploads folder. Rebuild after source changes. The upgrade test creates its own seller and listing in a temporary database.

## Acceptance evidence

The table names the test files under [integration](tests/integration), [UI](tests/ui) and [mobile](tests/mobile). Each row combines the relevant checks. Browser scenarios run in Chromium, Firefox and WebKit.

| Check | Verified outcome | Test files |
| --- | --- | --- |
| 1 | Guests find garments by Arabic search. Transactions require phone verification. | dv01-mvp-checks, marketplace.spec |
| 2 | A ₪200 merchant item at ₪170 meets the 15% discount and leaves ₪161.50 before optional costs. ₪180 fails. | dv01-mvp-checks |
| 3 | Checkout expiry releases the relevant variant units. A submitted order keeps its reservation. | dv02-mvp-checks, dv02-concurrency-and-clocks |
| 4 | The donor chooses privately. Applicants stay private and commercial fees do not apply. | dv05a-donations-api, dv05-private-catalog |
| 5 | A managed ₪100 sale leaves ₪80 before transport without an extra inspection charge. Failed inspections assign the fee to the responsible party. | dv03-mvp-checks, dv03-hardening-regressions |
| 6 | Delayed combined orders offer buyer choices without surprise charges. The two seven-day periods have separate clocks. | dv03-mvp-checks, dv03-hardening-regressions |
| 7 | Disputes freeze proceeds. Full refunds reverse commission. Weekly statements reconcile, including recovery after payout. | dv04-disputes-api, dv04a-refund-routes-and-reconciliation, dv03-hardening-regressions |
| 8 | Buyers see individual and merchant return terms before checkout. Justified refusal carries no penalty. | rtl-storefront, dv04-disputes-page, dv04-disputes-api |
| 9 | Seller verification and garment inspection are separate. Public views exclude personal contacts and donation history. | dv01-mvp-checks, dv03-hardening-regressions, dv05-private-catalog, dv04c-blind-reviews |
| 10 | An inspection request leaves stock available until confirmation. Checkout, decline and expiry follow separate paths. | dv02-mvp-checks, dv03-mvp-checks |
| 11 | The same owner can list a personal jacket. Simple shop listings require approval and the minimum discount. Mixed orders split by channel. | dv01-mvp-checks, dv03-hardening-regressions |

Additional tests cover concurrent SQLite writes from separate threads, controlled expiry times, removal of photo location metadata, request origin checks, upgrades from a populated synthetic version 1 database, private reviews, saved searches, notification timing and all nine staff reports.

## Browser and operating limits

The browser suite checks Arabic right-to-left search at 360 and 390 pixels, mixed Arabic and Western digits, public garment preview images, private donation access, the installable app manifest and an Arabic offline reconnect page. Offline shopping is unavailable. The suite runs 19 tests per engine, including invitation claim and photo access after revocation. Firefox uses a touch viewport without mobile device emulation. To check the offline page in Firefox, the test stops its local server because browser offline mode blocks navigation before the service worker can respond. Only Chromium exposes the installation diagnostics used here. Physical device installation remains unverified.

Each engine runs seven automated axe scans. They cover invalid phone and verification code errors, a checkout submission error, an open product report with a simulated defect, merchant listings, a pending listing with the shop application form, and the staff dashboard with a pending item. They test applicable WCAG A and AA rules through 2.2. Manual screen reader checks and testing on physical devices are still needed.

### Local marketplace rehearsal and Arabic mobile audit

Each browser test starts with its own temporary database. The [four-account rehearsal](tests/mobile/rehearsal.ts) uses separate sessions for a buyer, shop, managed seller and administrator. It checks a ₪170 shop sale, the ₪8.50 fee, a dispute hold and full refund. A ₪100 managed sale leaves ₪80 pending for its owner. After the buyer declines and stock is released, staff record a simulated ₪5 inspection fee in the Arabic admin screen. The test checks amount validation, confirmation, replay of the same request, rejection of a second collection and receipt visibility after staff reload. It matches the receipt in buyer history and checks that neither the seller’s inspection list nor the shop’s own buyer history contains that reference. Staff can see the 30 most recent inspection receipts alongside active requests and unpaid fees. Separate tests cover collection after decision expiry, waived fees and the buyer’s countdown and error messages. It also checks that an unrelated account cannot open a reserved donation. The free handover leaves seller proceeds unchanged. This exercise provides no evidence of real demand or delivery capacity.

The [signed-in mobile audit](tests/mobile/marketplace.spec.ts) captures the home, product, account, selling, seller listings, statement, notification, cart, reports, disputes, reviews, staff and donation screens at 320, 390 and 768 pixels wide. It checks for horizontal page overflow and a minimum size of 44 by 44 pixels for visible header and navigation links, main links, buttons, selects and inputs, using labels for checkboxes, file uploads and radio buttons. A separate 768-pixel desktop browser test checks guest and staff navigation with space reserved for a scrollbar. The compact header and search area bring the first listing into view. The product page shows the price before the measurements and links directly to them. The account links wrap into rows on narrow screens. The audit opens seller statements at each width.

Development phone codes and simulated cash records support local testing. Notifications use the local inbox. Daily delivery targets 09:00 in Asia/Hebron and respects quiet hours. No external messaging or live payment delivery was tested. Commercial reports assign refunds to the original sale period, so a later refund can change an earlier period's figures.

## Catalog performance (DV-25)

Run `pnpm benchmark` from the project root. It creates a temporary SQLite database with the five sample listings and adds 1,000 sale listings across 25 more shops. The catalog alternates merchant dresses and personal jackets with different prices, descriptions and searchable Arabic text. Each added listing has its own variant and photo record but shares the corresponding sample image. The command removes its temporary data when finished.

The benchmark requests the first 40 sales out of 1,003, searches for `صيفي` among 500 matching listings, and opens a product. It measures each request separately, then starts all three together and measures how long the entire batch takes. Each scenario runs once to warm up and 30 times for measurement. The median averages the two middle times. The 95th percentile is the 29th fastest time out of 30.

Timings include application handling, request logging, response parsing and result checks. All requests use one process and one SQLite connection. The mixed batch does not measure independent shoppers across multiple connections. Network transfer, image downloads and rendering are excluded. Compare runs on the same machine under similar load. The test suite exercises a smaller catalog and checks correctness without imposing a machine-specific speed limit.

## Concurrent reservations and catalog queries (DV-27 and DV-28)

Run `pnpm benchmark:concurrent` to start two local servers with separate connections to one temporary database. Each of 30 rounds sends two buyers to reserve the same last unit while a seller checks inventory and a buyer searches in Arabic. The benchmark checks for one successful checkout, one HTTP 409 conflict, exactly one reservation for the winning buyer and session, and successful reads with the expected counts. It measures the four requests together, including response parsing. Overlapping requests do not guarantee simultaneous database writes.

Catalog queries still scan matching IDs and seller information to count results and preserve seller order across pages. They load photos, variants and seller counts only for the requested page. Migration 8 indexes photo and variant lookups by listing. Migration 17 adds the indexes for orders, messages, notifications, complaints and settlements.

On the same local machine, 30-run medians in milliseconds were as follows. These measurements describe the test data and machine only.

| Scenario | Before DV-28 | After DV-28 |
| --- | ---: | ---: |
| Browse | 46.86 | 3.54 |
| Arabic search | 23.90 | 3.29 |
| Product detail | 0.44 | 0.38 |
| Mixed batch | 69.84 | 6.95 |
| Concurrent requests | 35.13 | 7.68 |

## Server monitoring (DV-26)

After `pnpm build` and `pnpm start`, request `http://127.0.0.1:3001/api/health` using the configured host and port. A healthy server returns HTTP 200 and `ok: true`. HTTP 503 means a dependency check failed. Check the server's error output for a `health_failed` event.

- `database` means the server could not query photo records.
- `uploads` means the first recorded thumbnail could not be read or was empty. The check skips this sample when there are no photos. Run the backup checks to verify every reference.
- `web` means the built web entry page could not be read or was empty.

The server prints a JSON record per request, including when it serves only the API. The record contains the time, HTTP method, route template, response status and elapsed milliseconds. A route template uses placeholders such as `/api/listings/:id`. Request records omit actual identifiers, query strings, cookies, bodies and exception text. Responses with status 500 or higher go to the error stream. Unhandled exceptions carry a category of `database`, `storage` or `application`. Repeated failures warrant checking the affected route and the health result before resuming operations.

These local checks do not test write access, verify external providers, send alerts or establish readiness for real payments.

## Production configuration

Run `pnpm build` followed by `pnpm check:production` from the project root. The check reads environment variables and looks for the server bundle, web entry page and service worker. It does not open storage or start a listener. Unconfigured `NODE_ENV=production` runs stay blocked. When all pilot variables below are set with a built app, `check:production` prints `Production configuration OK.` and exits `0`, and `Dockerfile` runs cleanly with `HOST=0.0.0.0`.

| Setting | Meaning |
| --- | --- |
| `NODE_ENV` | Defaults to `development`. Other accepted values are `test` and `production`. |
| `HOST`, `PORT` | Local defaults are `127.0.0.1` and `3001`. `STAFF_WHATSAPP` mode allows `HOST=0.0.0.0` (for Docker/Railway). Choose a fixed port from 1 to 65535 for production. |
| `DATA_DIR` | Defaults to `data`. Set an absolute path on persistent private storage for production (e.g., `/data` mounted volume). |
| `TRUSTED_ORIGINS` | Comma-separated web origins. Production requires HTTPS (free provider subdomains like `https://<app>.up.railway.app` work). Omit paths, credentials, query strings and fragments. |
| `TRUST_PROXY` | Defaults to `false`. Set to `true` behind Railway/reverse proxies so HTTPS cookies and client rate limiting use forwarded headers. |
| `INVITE_ONLY` | Must be `true` for the pilot and for `STAFF_WHATSAPP` mode. |
| `STAFF_WHATSAPP` | Operator WhatsApp/phone digits (`9705...` or `9725...`) used for `wa.me` verification and non-WhatsApp `tel:` calls. Enables `StaffChallengePhoneAdapter` and `StaffReceipts`. |
| `PILOT_PAYMENTS` | Required in production with `STAFF_WHATSAPP`: `cash_only` (shop/courier cash receipts only; blocks `bank:` and `bank_transfer`), `cash_and_bank`, or `rehearsal`. |
| `ADMIN_PHONE` | Required in production with `STAFF_WHATSAPP`: the main admin's phone (`+970` or `+972`), different from the shop's WhatsApp number if possible. The server makes it an admin at every start. Set its password once with `admin-password` (see [Hosting on Google Cloud](deploy/gcp/README.md#main-admin)). |
| `DEV_OTP_VISIBLE` | Must be unset or `false` with `STAFF_WHATSAPP` and in production. |
| `ALLOW_DEV_SEED` | Leave unset or `false` for production. |
| `DEFAULT_PARCEL_DELIVERY_FEE_AGOROT` | Optional integer (`0..100000`, default `2000`). Parcel delivery quote in agorot. |
| `DEFAULT_BANK_TRANSFER_FEE_AGOROT` | Optional integer (`0..50000`, default `500`). Seller bank transfer fee in agorot. |
| `INSPECTION_DECISION_HOURS` | Optional integer (`1..168`, default `24`). Buyer decision window after an inspection report. |
| `INSPECTION_COMPLETION_HOURS` | Optional integer (`1..336`, default `72`). Deadline to complete a confirmed inspection. |
| `ACCEPTED_OFFER_CHECKOUT_HOURS` | Optional integer (`1..168`, default `12`). Checkout window for an accepted offer. |
| `RETURN_WINDOW_HOURS` | Optional integer (`1..336`, default `24`). Post-delivery return/complaint window override for personal sales (also acts as fallback for merchant sales if `MERCHANT_RETURN_WINDOW_HOURS` is unset). |
| `MERCHANT_RETURN_WINDOW_HOURS` | Optional integer (`1..336`, default `48`). Post-delivery return/complaint window override for merchant sales. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional Web Push triple (all three required together; key pair validated at startup; `VAPID_SUBJECT` must start with `mailto:` or `https://`). Generate keys at ₪0 with `pnpm web-push:keys`. |
| `MAINTENANCE_TOKEN` | Optional secret (min 16 chars) allowing an external cron to call `POST /api/admin/maintenance/run` with `Authorization: Bearer <token>` (rate-limited to 10 attempts / 10 min per client). |

Keep the shop phone's browser signed in as staff: each visitor's WhatsApp message ends with a link that opens their request in `/admin`. Type the last 4 digits of WhatsApp's real sender there before confirming: the page hides them and refuses a different number. A matching link alone proves nothing. Requests expire after 30 minutes, and visitors without a valid invitation never appear.

Admins sign in with their phone number and their own password (5 tries per device address and 30 per number in 10 minutes). Another admin can reset a forgotten one in `/admin`. An admin without a password signs in through WhatsApp once, and only an admin can confirm that request. Once signed in, use `/admin` to confirm incoming WhatsApp/call verification references and to issue, look up, revoke, or clean up invitations without SSH.

## Full-stack hardening updates (DV-49..DV-54)

- **Security headers & persistent rate limits:** Every response carries `Content-Security-Policy` (`script-src 'self'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and HTTPS-only `Strict-Transport-Security`. OTP decoy/password/phone attempts and photo uploads (`40/hr` per user) persist in SQLite `rate_limit_hits` (Migration 14) so container sleep or restarts do not reset limits.
- **Instant nav counts & adult/staff guards:** `GET /api/nav-counts` processes queued notifications for the signed-in user immediately (and dispatches Web Push when configured). Both `requireStaff` and `/api/nav-counts` consistently require `phoneVerified` and `isAdultConfirmed`; the client shell skips `/api/nav-counts` until onboarding finishes.
- **Post-onboarding profile editing:** Verified members can edit `aliasName` and `area` via `PATCH /api/auth/profile` and the inline **تعديل البيانات** form on `/auth` (contact-filter enforced). `POST /api/auth/profile` remains onboarding-only (`409` after completion).
- **Full `.tar.gz` admin backup & restore:** `GET /api/admin/backup` streams a verified POSIX ustar `.tar.gz` archive containing `jenin.db`, `uploads/`, and SHA-256 `manifest.json` (`?format=sqlite` remains available and does not update the full-backup freshness indicator). `pnpm restore <archive.tar.gz> <new-folder>` caps decompression at 256 MiB and rejects path traversal, duplicate entries, absolute paths, and symlinks before restoring.
- **Orphan-photo GC & serverless maintenance:** Uploads unlinked (`listing_id IS NULL`) for over 24 hours — plus unreferenced disk files older than 24 hours left behind by cascaded deletes — are purged via `imageStorage.delete()`. Maintenance runs at startup, hourly, lazily on incoming requests (throttled every 15 minutes when live), and on demand via `POST /api/admin/maintenance/run` (admin session or rate-limited `Bearer MAINTENANCE_TOKEN`).
- **Zero-cost privacy-preserving Web Push:** Pure Node 22 RFC 8291 (`aes128gcm`) + RFC 8292 (VAPID) adapter allows only known push-service HTTPS hosts (`redirect: 'manual'`, no IP literals/localhost/custom ports), validates the VAPID key pair at startup, sends `lockScreenTitleAr` / `lockScreenBodyAr` (redacted by default when `lockScreenPrivateMode` is on), auto-prunes `404`/`410`/invalid-key subscriptions, unsubscribes on sign-out and account deletion, handles VAPID key rotation, and pairs with `sw.js` `push` / `notificationclick` handlers and the toggle in `/notifications`.
- **Q29 checkout reliability enforcement:** Two unjustified refusals in 90 days trigger `requiresDeliveryPrepayment` (shop pickup only in `cash_only` mode); three trigger `codRestricted` (shop pickup only across payment modes). Checked in `/api/cart`, `startCheckout`, `submitCheckout`, and `FulfillmentChooser`.
- **Physical Android + iOS & Arabic screen-reader QA checklist (manual before wider pilot):**
  - [ ] Install PWA on Android Chrome and iOS Safari (`Add to Home Screen`); verify icon, RTL splash, and standalone header spacing.
  - [ ] Enable Web Push in `/notifications` on a real device; verify lock-screen notifications hide garment names, prices, and donation details.
  - [ ] Complete a full WhatsApp sign-in round-trip (`wa.me` handoff -> send reference -> return to tab -> auto-sign-in without flicker).
  - [ ] Upload a live phone camera photo; confirm display/thumb conversion works and EXIF/GPS metadata is stripped.
  - [ ] Edit alias and town via **تعديل البيانات** on `/auth` at 320px/390px with no horizontal overflow.
  - [ ] Spot-check navigation, cart, listing forms, and error alerts with Arabic TalkBack (Android) and VoiceOver (iOS).

## Backup and restore (DV-24)

Stop the server and other writers first. The database and photos must stay unchanged until backup completes. Use private storage outside the repository and web root. The destination's parent must exist. Both commands require a new destination folder.

```powershell
pnpm.cmd backup D:\private\jenin-snapshot
pnpm.cmd restore D:\private\jenin-snapshot D:\private\jenin-restored
pnpm.cmd restore D:\private\jenin-marketplace-backup.tar.gz D:\private\jenin-restored
```

Backup reads `jenin.db` and `uploads` from `DATA_DIR` or the local `data` folder. It uses SQLite's backup operation, checks database integrity and relationships, checks all photo references and compares file contents using SHA-256 checksums. The final `manifest.json` records those checksums. Restore accepts either a backup directory or a `.tar.gz` archive downloaded from `/admin`, checks the backup before copying and verifies the new copy. A mismatch or missing photo stops the command. Leave any failed destination unused and retry with a new name.

Keep both the original and backup. Test the restored copy with the same app version before switching `DATA_DIR`. These commands do not schedule transfers, encrypt backups or replace a separate protected copy. Backups contain private messages, sessions and photos.

## Restore rehearsal (DV-07)

Run `pnpm.cmd exec vitest run tests/integration/dv07-recovery.test.ts` to repeat the [isolated rehearsal](tests/integration/dv07-recovery.test.ts). It creates synthetic accounts, photos and transactions, then removes its temporary folders. The following procedure describes the steps it tests.

1. Pause writes to both the database and uploads. Record order totals, reservations, active holds and unread message counts for comparison.
2. Run `pnpm backup <new-backup-folder>` while writes remain paused. Wait for confirmation that the standalone database and photos were verified and the checksum manifest was written.
3. Run `pnpm restore <backup-folder> <new-restore-folder>`. Restore verifies checksums, database integrity, foreign keys and photo references before creating the new folder and again after copying. Preserve both the original and backup. Open the restored copy with the same application version and point image storage at the restored uploads.
4. Check that `PRAGMA integrity_check` returns `ok` and `PRAGMA foreign_key_check` returns no rows. Compare orders, ledger, cash records, reservations, complaints, holds, photo records and donation requests to the baseline.
5. Check the restored app with the test recipient and an unrelated user. The recipient should see the same donation thumbnail and unread messages. The other user must be denied the photo, reserved donation and dispute. Stop if any check fails and keep the original intact.

The rehearsal recovered one active reserved unit and a ₪114 hold against a ₪120 sale. It tests local restoration only. Automated off-site backups and recovery of a live shop were outside this exercise.

## Managed seller permissions (DV-08)

The [managed role tests](tests/integration/dv08-managed-roles.test.ts) cover these first-release limits using simulated cash.

| Action | Who may decide | Verification |
| --- | --- | --- |
| Respond to a buyer offer | Seller | Staff acceptance and counteroffers fail. The seller can accept or counter on their turn. The [seller controls](tests/ui/dv08-offers.test.tsx) accept Arabic digits and hide during the buyer’s turn. |
| Set the asking price | Seller | Staff intake can update the estimate. An attempted price override leaves the seller's price unchanged. There is no separate price editing route. |
| Agree to a voluntary settlement | Buyer and seller | Only the other party can accept a proposal. Staff cannot sign for the seller. |
| Approve a voluntary refund | Seller through agreement with the buyer | Both full and partial managed refunds without approval fail before cash or ledger changes. |
| Resolve a platform dispute | Staff under the dispute process | Staff can rule after the response period and record the approved amount. A buyer or seller with staff privileges cannot decide their own case or appeal. |

The approval requirement applies to managed sales. For a voluntary refund, use a complaint proposal and have the other party accept it. The platform also supports a ruling after review. There is no standalone seller refund authorization or price editing screen. Self-service orders retain the existing staff refund process covered by [refund tests](tests/integration/dv04a-refund-routes-and-reconciliation.test.ts).

Storage, inspection, a suggested minimum and seller silence confer no authority to act for the seller. Responsibility for mistakes remains open.

## Financial retries and price entry (DV-09 and DV-10)

For collections, refunds, seller payouts and inspection fees, repeat the original details and request key exactly. The [retry tests](tests/integration/dv09-retries.test.ts) check that a completed request returns the same receipt. Changed requests and older records without enough matching information return a conflict.

If the provider outcome is unknown or a local write fails after a provider call, further attempts on that operation and record are blocked even with a new key. Compare the provider record and receipt, local cash entries and ledger before any further action. Preserve the pending record. Use the administrator review process below. Manual receipts remain reserved even after a rollback. Manual investigation is required.

## Replacement payouts (DV-11)

Staff can prepare a replacement statement after a refund or dispute changes a seller’s balance. The system blocks payment while any earlier payout for that seller is pending or marked failed, even if the earlier settlement was invalidated. A fresh request key or manual receipt cannot bypass the block. The [admin warning](tests/ui/dv11-payout-warning.test.tsx) appears beside the affected settlement. Other sellers can still be paid.

The [replacement payout test](tests/integration/dv11-replacement-payout.test.ts) simulates a successful provider response followed by a local recording failure, then a partial refund and replacement statement. Preserve the receipt and investigate the payment before taking further action.

Seller offers accept grouped amounts such as ١٠٠٬٠٠٠ and decimal amounts such as ٩٥٫٥٠. A group after a thousands separator must have three digits. The form rejects ٩٥٬٥٠ to avoid misreading the price.

## Reviewing uncertain payments (DV-12 and DV-13)

Open **دفعات تحتاج إلى مراجعة** on the admin page or follow **مراجعة الدفعات** beside a blocked payout. Staff can inspect amounts, timestamps, record IDs, known receipts and related ready settlements. Only administrators can record decisions and see the latest 100 audit entries.

Check the provider statement independently against local receipts, cash entries and ledger balances. Enter an evidence reference and reason. Keep personal information and credentials out of both fields.

| Evidence | Decision and effect |
| --- | --- |
| Inconclusive | Choose **غير محسومة**. A note is added and further payments remain blocked. |
| The provider confirms no payment | Choose **تأكد عدم الدفع**. The attempt stays in history. A new request with a fresh key is permitted, subject to the usual checks. No money moves automatically. |
| The provider confirms payment | Choose **تأكد الدفع**. Enter the exact receipt and amount in shekels. This records the original transaction locally without contacting the provider. For an invalidated payout, the original payment is recognized, only replacement statements using the same ledger entries are cancelled and later refunds remain in the seller balance. |

Final decisions cannot be edited or repeated. The audit stores the original attempt, actor, time, amount, evidence reference and reason. An active request cannot be resolved. A pending record left without an error by a process interruption also remains blocked for investigation. Collections, inspection fees and refunds without verifiable original request details stay blocked for both paid and unpaid decisions. Record an unknown outcome to document the investigation. Cancellation is blocked while an order collection is unresolved, so the original handover can still be recorded.

The [isolated tests](tests/integration/dv11-replacement-payout.test.ts) simulate local recording failure for all four operations, verify the original provider call count and check the audit trail. No live payment integration was exercised.

## Before operating with real customers

- Obtain written confirmation covering registration, tax and the permitted payment and settlement arrangements. Keep real money handling disabled.
- Have a local lawyer review `/terms` and `/privacy`; the wording is a draft.
- Fill in the shop details in `/admin` (address, hours, numbers).
- Obtain signed courier terms covering city and village prices, failed delivery and return costs.
- Measure available owner hours against actual workload, including time spent on items that never sell.
- Decide who covers costs when the shop makes a measurement or description error. Keep delegated seller actions disabled.

The original planning and Phase 2 documents describe the evidence needed. No external approvals, field visits, pilot sales or deployment are implied by this technical review.

## Account deletion and Arabic journeys (DV-29 and DV-30)

On the Arabic account page, open الخصوصية وحذف الحساب and confirm deletion. Test only with a disposable account. The server removes profile identifiers, sessions, verification codes, saved searches, favourites, notifications and cart items. It archives listings. Returning with the same phone creates a separate account. A pending application, open transaction, reservation, dispute, inspection or unpaid balance can block deletion. Unconfirmed inspection requests close when an account is deleted. Accepted offers remain protected until checkout or expiry. Staff and flagged accounts require manual review.

An internal ID remains for transaction history. Messages, uploaded photos, archived content and existing backups can still contain personal data. Restoring an older snapshot can reverse deletions. Reconcile deletions and revoke old sessions before allowing access to a restored copy. Expired sessions and verification codes are removed at server startup, hourly while running and on valid phone-code requests. Confirm retention periods and backup disposal rules before handling real customer records.

The signed-in browser audit visits all 13 routes at 320, 390 and 768 pixels. It checks Arabic language and direction, layout width and touch target size. Separate scenarios exercise deletion, sale, refund, inspection and private donation handover.

## Scheduled recovery checks (DV-31)

Use an existing private directory outside the project and data directory. The command resolves links and rejects the project, web root, data directory, uploads and their subdirectories. Check storage permissions separately. Keep writers paused during each snapshot as for manual backup. Use a maintenance window or an offline copy. Never point these commands at public storage.

```powershell
pnpm.cmd recovery once D:\private\jenin
pnpm.cmd recovery check D:\private\jenin
pnpm.cmd recovery daily D:\private\jenin
```

The daily process runs immediately and every 24 hours while running. The scheduler publishes a snapshot only after restoring a temporary copy for verification. A failed attempt leaves the previous verified snapshot available to the independent check. A failure stops the process with a nonzero exit code. Monitor that exit and run the independent check from a separate scheduler. It restores the newest snapshot and fails if missing, damaged, incomplete, future-dated or older than 25 hours. Investigate failures before restarting. Keep enough space for the temporary restore. No automatic deletion, remote transfer or external alerts are enabled.

## Private staging rehearsal (DV-32)

Run `pnpm staging` with Chromium installed. It builds the app, binds only to 127.0.0.1 on a temporary port and creates disposable sample data. Four accounts use simulated verification and cash handling. The rehearsal checks health, exercises commerce and donations, stops the server, backs up and restores to a new directory, restarts, checks health again and verifies completed donation history and outsider restrictions. It removes temporary data afterwards. This local rehearsal leaves production safeguards in place.
