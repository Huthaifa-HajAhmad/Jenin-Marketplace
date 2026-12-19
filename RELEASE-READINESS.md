# Jenin Marketplace release readiness

The local build passed all 11 scenarios in [the MVP scope](06-mvp-scope.md). **Real-money launch remains on hold.** These results cover simulated transactions and browser tests. They provide no evidence of real courier performance, payment processing or shop capacity.

## Repeat the checks

The verified environment used Node.js 22.24.0 and pnpm 12.29.0. On a fresh machine, install dependencies with `pnpm.cmd install --frozen-lockfile` and the browsers with `pnpm.cmd exec playwright install chromium firefox webkit`. Run these commands from the project root in order.

```powershell
pnpm.cmd typecheck
pnpm.cmd lint
pnpm.cmd test
pnpm.cmd build
pnpm.cmd test:mobile
```

The verified run passed type checking, lint, 220 tests across 44 files, the client and server build, and the mobile suite. The mobile suite starts the built server on a local port with a temporary database and uploads folder. Rebuild after source changes. The upgrade test creates its own seller and listing in a temporary database.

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

The browser suite checks Arabic right-to-left search at 360 and 390 pixels, mixed Arabic and Western digits, public garment preview images, private donation access, the installable app manifest and an Arabic offline reconnect page. Offline shopping is unavailable. The suite runs 17 tests per engine. Firefox uses a touch viewport without mobile device emulation. To check the offline page in Firefox, the test stops its local server because browser offline mode blocks navigation before the service worker can respond. Only Chromium exposes the installation diagnostics used here. Physical device installation remains unverified.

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

Catalog queries still scan matching IDs and seller information to count results and preserve seller order across pages. They load photos, variants and seller counts only for the requested page. Migration 8 indexes photo and variant lookups by listing.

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

Run `pnpm build` followed by `pnpm check:production` from the project root. The check reads environment variables and looks for the server bundle, web entry page and service worker. It does not open storage or start a listener. It exits with an error while the app uses development phone codes and simulated cash collection. Setting `NODE_ENV=production` also blocks startup before database changes. Never expose the development server to customers.

| Setting | Meaning |
| --- | --- |
| `NODE_ENV` | Defaults to `development`. Other accepted values are `test` and `production`. |
| `HOST`, `PORT` | Local defaults are `127.0.0.1` and `3001`. Choose a fixed port from 1 to 65535 for production. Zero asks the system to pick a port during local tests. |
| `DATA_DIR` | Defaults to `data`. Plan an absolute path on persistent private storage for production. |
| `TRUSTED_ORIGINS` | Comma-separated web origins. Production requires HTTPS. Omit paths, credentials, query strings and fragments. |
| `TRUST_PROXY` | Defaults to `false`. Set to `true` only behind a trusted proxy. |
| `ALLOW_DEV_SEED` | Leave unset or `false` for production. |

The check does not verify hosting, network configuration, provider contracts or operating permissions.

## Backup and restore (DV-24)

Stop the server and other writers first. The database and photos must stay unchanged until backup completes. Use private storage outside the repository and web root. The destination's parent must exist. Both commands require a new destination folder.

```powershell
pnpm.cmd backup D:\private\jenin-snapshot
pnpm.cmd restore D:\private\jenin-snapshot D:\private\jenin-restored
```

Backup reads `jenin.db` and `uploads` from `DATA_DIR` or the local `data` folder. It uses SQLite's backup operation, checks database integrity and relationships, checks all photo references and compares file contents using SHA-256 checksums. The final `manifest.json` records those checksums. Restore checks the backup before copying and verifies the new copy. A mismatch or missing photo stops the command. Leave any failed destination unused and retry with a new name.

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
