# Jenin clothing marketplace

## Local development

Use Node.js 22.24.0 and pnpm 12.29.0. Run `pnpm install --frozen-lockfile`, then
`pnpm build` and `pnpm start`. Open http://127.0.0.1:3001. The server uses local
storage and development phone verification. Keep it on your machine.
For [local invitation tests](RELEASE-READINESS.md#individual-pilot-invitations),
set both `INVITE_ONLY=true` and `DEV_OTP_VISIBLE=true` and use disposable numbers.

Run `pnpm check:production` to validate pilot configuration without opening the database.
Unconfigured production runs stay blocked; invite-only pilots using `STAFF_WHATSAPP`,
`PILOT_PAYMENTS`, `ADMIN_PHONE`, and `ADMIN_BOOTSTRAP_TOKEN` can start cleanly behind HTTPS
(see [release readiness](RELEASE-READINESS.md#production-configuration) and [Dockerfile](Dockerfile)).
Run `pnpm web-push:keys` to generate zero-cost VAPID keys for optional privacy-safe Web Push notifications.
Server modules under `src/server/` are split into focused modules (`<=450` lines/file with barrel re-exports) alongside `src/web/` (`<=300` lines/file).

See [release readiness](RELEASE-READINESS.md) for test commands and launch limits.
GitHub Actions runs the checks on pull requests and pushes to `main`.
Use a separate branch for each change and open a pull request into `main`.

## Planning record

**Planning handbook · 13 December 2026 · Version 1.1**

An Arabic-first mobile marketplace for personal resale, merchant discounts and private donations in Jenin Governorate, Palestine. The commercial goal is a sustainable income for the owner. Start with the resources already available and a cash budget of **₪0**.

**Ownership decision, Q58.** The brother who works in clothing is the intended sole business owner. His sibling develops and maintains the platform as a contribution. Confirm the owner's operational commitments, software rights and formal arrangements before launch.

## Start here

For the owner, read the vision, fee rules and operating guide. For a pilot, start with research and the risk register. For design and development, use the product requirements and scope. For any individual choice, look up its number in the decision register.

| Document | What it contains |
|---|---|
| [01 · Project vision](01-project-vision.md) | People, purpose, ownership, alternatives and boundaries |
| [02 · Business requirements](02-business-requirements.md) | Fees, seller proceeds, payments, returns, service levels |
| [03 · Product requirements](03-product-requirements.md) | Access, Arabic experience, listing standards, measurements, moderation |
| [04 · Business model canvas](04-business-model-canvas.md) | Nine parts of the business model, costs and income examples |
| [05 · Operational workflows](05-operational-workflows.md) | Shop, couriers, deadlines, donations, complaints and settlements |
| [06 · MVP scope](06-mvp-scope.md) | Minimum viable product, phased releases and acceptance scenarios |
| [07 · Decision register](07-decision-register.md) | All 60 topics with original numbering, status and limits |
| [08 · Risk register](08-risk-register.md) | Practical risks, leads, unresolved details and conflicting requirements |
| [09 · Research and validation](09-research-and-validation.md) | Interviews, pilot design, evidence to collect and primary sources |
| [10 · Development roadmap](10-development-roadmap.md) | Sequence, customer acquisition, targets and expansion conditions |

## Commercial baseline

| Decision | Starting point |
|---|---|
| Standard sales | 5% seller commission on actual sale price |
| Managed sales | 20% total including inspection, ₪30 minimum estimated value |
| Optional inspection | ₪5 per item, responsibility depends on findings |
| Shop offers | At least 15% below a credible regular price |
| Donations | Free items and no commission, donor chooses privately |
| Delivery | Free shop pickup, customer-paid home delivery, seller-funded inbound transport |
| Payouts | Weekly once eligible, free cash collection, actual electronic fees disclosed |

## How to read this record

The 60 topics form a planning baseline. Some record context or assumptions. Items marked proposed, illustrative, subject to confirmation or pending remain open. The [decision register](07-decision-register.md) records intent, the [risk register](08-risk-register.md) flags unresolved points and the detailed chapters explain operations. If those differ, resolve the issue explicitly before implementation.

**First practical check.** Sit down with the owner, confirm the premises and available hours, then walk a ₪100 order from listing through handover and weekly payment. A standard sale produces just ₪5 before costs. Measure the work and confirm that the payment and collection arrangements are viable.

**Inspection reservations.** Once the seller confirms an inspection request, the item is reserved for that buyer throughout the inspection and for a short decision period afterward. The exact duration is open.

**Personal and shop listings.** Shop owners may list their own clothes separately. All shop inventory follows merchant rules.

**Open for the pilot.** The [risk register](08-risk-register.md) tracks which decisions the owner may make on a managed seller’s behalf and who covers mistakes.

No launch, legal approval, bank or courier agreement, technical trial, customer pilot or profitability has been claimed. The source documents are editable Markdown. The single-file HTML handbook and ZIP are snapshots of this version.
