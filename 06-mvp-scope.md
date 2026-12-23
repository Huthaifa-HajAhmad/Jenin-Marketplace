# 06 / Minimum viable product scope

**Q56.** The minimum viable product (MVP) is the first usable release that can test the business. The chosen approach combines a small manual pilot with focused mobile development. This document distinguishes the full release commitment from a smaller first rehearsal. A rehearsal can run before every feature is available.

## Phase 0 · Manual validation

Interview the owner, shops, personal sellers, donors and buyers. Obtain genuine listing permission. Confirm premises, routes, charges, payout arrangements and minimum operating requirements. Rehearse the whole journey with sample records. Run real transactions only once the operational and legal checks are satisfied.

Start with existing resources. The owner can record reservations, inspections, custody, cash, issues and settlement manually. Preserve private records outside public listings. Track actual effort and costs. See the [pilot plan](09-research-and-validation.md).

## Phase 1 · Initial public release

| Capability | Minimum useful result | Manual support allowed |
|---|---|---|
| Arabic mobile experience | Right-to-left on Android and iOS, category navigation, readable Arabic and prices | Review language with local users. |
| Registration and verification | Guests browse. Adults create accounts. Phone verification gates all transactions. | Check merchant evidence manually. |
| Accounts | Private identity, public alias, fair shop and individual discovery | Review shops and investigate price reports. |
| Listings | Publish eligible garments with photos, condition, defects, measurements and expiry | Review first listings and reports. |
| Variations | Switch modes, manage quantities by size and color, adjust physical stock | Seller confirms actual availability. |
| Discovery | Search, synonyms, filters, favorites, saved searches, price and match alerts | Curate initial home sections. |
| Donations | Donor chooses a verified recipient privately. No item charge or commission. | Staff coordinate collection. |
| Communication | Restricted text, structured questions, offers, counteroffers and final price | Review flagged content. |
| Cart and checkout | Group by seller, show fees and hold exact variants for 10 minutes | Resolve offline stock conflicts. |
| Orders | Confirm, prepare, hand over, track, cancel and notify | Staff update exceptions. |
| Pickup and shipping | Free collection, approved shipping and buyer choice on delays | Staff arrange courier and combine at the hub. |
| Inspection and management | Request service, display report and assign approved fees | Owner inspects, takes photos and sells on behalf of clients. |
| Money | Transparent fees, confirmed cash records, seller statement, eligible weekly payouts | Reconcile collections and pay manually under approved arrangements. |
| Trust | Blind reviews, listing reports, restricted identities, private buyer reliability | Moderate reports and appeals. |
| Returns and disputes | Record evidence, status, remedy and disputed amount | Administrators decide and document. |
| Notifications | In-app inbox, push alerts and category preferences | Handle critical exceptions directly. |
| Administration | Review people, listings, inventory, orders, inspections, custody, complaints and settlement | One operating team can manage the pilot. |

### Minimum end-to-end checks before release

1. A guest can find a garment using Arabic terms but cannot transact without phone verification.
2. A merchant’s ₪200 item discounted to ₪170 passes the 15% rule and shows ₪161.50 seller proceeds before optional costs. A ₪180 offer as the initial merchant price fails the discount rule.
3. A person can list two variants. An expired checkout restores only the units still available. An order submitted in time remains reserved.
4. A donated item has no sale fees or public applicant list. The donor picks a recipient privately.
5. A managed ₪100 sale pays ₪80 before transport with no extra inspection charge. A failed inspection identifies the correct payer.
6. A delayed seller in a combined order triggers buyer choices without a surprise fee. Both seven-day windows are distinguishable.
7. A complaint keeps the disputed amount out of settlement. A fully refunded sale no longer earns commission. The weekly statement reconciles.
8. An individual and merchant can see their applicable return terms before checkout. A justified refusal leaves buyer reliability intact.
9. A shopper can distinguish seller verification from product inspection. Personal contact details and donation activity stay off public profiles.
10. Two buyers want the same garment. A request alone leaves it available. After seller confirmation, only the requester can proceed during inspection and the short decision period. Verify checkout, decline and expiry separately.
11. A shop owner lists a personal jacket and shop stock. The jacket follows individual rules. The stock still requires merchant approval and at least a 15% discount, even in simple mode.

All 11 acceptance checks are automated and verified locally against simulated providers; see [release readiness](RELEASE-READINESS.md#acceptance-evidence) for test coverage and current results. Real-money public launch remains gated on the Phase 2 legal, payment, courier, and shop-capacity checks.

## Phase 2 · Automate work proven useful

Consider courier integration, automated consolidation, advanced merchant inventory, managed-sale workflows, deeper financial reports, digital payments, public wanted posts, saved garment measurements, smarter recommendations and image text detection. Keep the corresponding basic functions in Phase 1 where listed.

## Phase 3 · Expand carefully

Evaluate charity partnerships, more pickup locations and governorates, language support and other resale categories. Expand geographically before major category expansion. Electronics and appliances require separate condition, inspection and return policies.

## Scope discipline

Do not assume every Phase 1 control needs a custom system on day one. Test the simplest complete purchase first. Keep a record of manual costs and recurring failures. Use that evidence to order development without silently dropping any approved capability.
