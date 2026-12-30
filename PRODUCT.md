# Jenin Marketplace (سوق جنين للملابس)

## Purpose
Private, invite-only Arabic RTL clothing marketplace (`من الناس لكل الناس، اعرض ما تملك بسهولة!`) serving households and partner shops, with its physical pickup and inspection hub in Jenin.

## Channels
- **Personal resale (5% fee):** Individual sellers list pre-owned or unworn clothing with measurements and condition disclosures. Personal sales carry a 24-hour post-delivery window for complaints and seller-approved discretionary returns (`DEFAULT_PERSONAL_RETURN_WINDOW_HOURS = 24`).
- **Managed resale (`خلّيها علينا`, 20% fee):** Sellers submit basic item details without upfront photos or cm measurements and drop the garment at the shop; staff attach real photos and required cm measurements via `/api/admin/managed/:listingId/intake` before activation and inspection.
- **Merchant deals (15%+ discount):** Verified local shops offer stock discounted at least 15% off the regular shop price (new/sealed is enforced for `socks_sealed`) with optional shop pickup or hub consolidation.
- **Private donations (0% fee):** Dignified, commission-free clothing donations with strict donor/recipient privacy and no public applicant lists or profile badges. Recipient-paid delivery requires a landmark and valid Palestinian phone number, visible only to the requester and staff (`GET /api/admin/donations/deliveries`).

## Pilot Operating Rules
- **Access:** Invite-only (`INVITE_ONLY=true`) with individual hash-stored tokens (7-day expiry while unclaimed), Google sign-in + in-account WhatsApp verification for invited members, and staff-confirmed phone verification. Verified `admin` and `staff` accounts (`phone_verified = 1`) can link and sign in with Google OAuth; admins with a linked Google account are not forced onto mandatory password setup (`needsPassword: false`), and unlinking Google is blocked (`409`) when `staffWhatsapp` is enabled and no fallback password is set. Promoting an account or syncing bootstrap admins preserves `google_accounts` when `phone_verified = 1` and clears them only when `phone_verified = 0`.
- **Payments:** Cash at the hub/shop (`PILOT_PAYMENTS=cash_only` during pilot); online bank transfer remains gated behind approval.
- **Orders & Inspection:** Buyers manage active inspections, offers, and orders in `/orders` (`طلباتي`) with 10-minute checkout holds in `/cart`. A paid delivery needs an address before it is sent. Buyers can cancel until the item reaches the shop (direct delivery: until the seller confirms). The `₪5` inspection fee is charged to the requester when the item matches its description (even if declined) and shifted to the seller on a material mismatch. When the order that carries a combined parcel's delivery fee is cancelled, the fee moves to a remaining order. Staff can close any unpaid order with a reason; "المشتري لم يستلم" is offered only after the collection time ends or when a delivery failed, because it counts against the buyer.
- **Complaints:** Buyers and sellers can open a complaint until the return window saved on the order ends: one before the handover and one after it. Staff can open one at any time.
- **Listings:** New words in a listing (title, description, brand and similar) pass the same review rule as a new listing and remove its inspection badge. Price and stock changes apply at once.
- **Courier cash:** Money that a buyer paid to a courier stays listed for staff until it reaches the shop. Seller payouts do not wait for it.
- **Privacy & Security:** GPS/EXIF metadata stripped from all uploaded images. Notification lock-screen previews and Web Push payloads hide sensitive item names, amounts, and donation details by default. Strict CSP/security headers, HTTPS HSTS, persistent SQLite rate limits, and no third-party font or analytics requests.
- **Profile & Ops:** Post-onboarding display name and town editing via `PATCH /api/auth/profile` and `/auth`; full verified `.tar.gz` backups (DB + uploads + SHA-256 manifest); 24h orphan-photo GC; env-driven fee/clock/VAPID/maintenance settings; Q29 buyer reliability enforced on non-pickup checkout.
- **Locale:** Arabic (`ar`, `dir="rtl"`), `Asia/Hebron` time zone, Western digits (`0-9`) with `<bdi dir="ltr">` bidi isolation for currency (`₪`), phone numbers, IDs, and mixed Latin/Arabic strings.
- **Zero-clutter UX:** Cut taglines, redundant helper text, and repeated disclaimers. Layouts should explain themselves through hierarchy, clear labels, empty states with actions, and progressive disclosure.

## Engineering Experience Principles
- **UX:** Tactile, cohesive Modern Levantine design system, single-tap mobile flows, honest disabled states, wake-up resilience on serverless sleep.
- **DX:** Tailwind v4 `@theme` tokens as the single source of truth, thin UI primitives (`src/web/components/ui/`), centralized HTTP/query-key/image-upload helpers, strict TypeScript + ESLint + Vitest + Playwright verification.
- **AX:** Clean module boundaries (`src/web/` `<=300` lines/file, `src/server/` split into focused modules `<=450` lines/file with barrel re-exports), accurate Arabic/English domain semantics, explicit contracts (`src/shared/contracts/api.ts`), zero dead dependencies/routes, self-documenting `DESIGN.md` and `PRODUCT.md`.
