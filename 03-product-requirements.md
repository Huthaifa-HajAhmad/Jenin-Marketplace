# 03 / Product requirements

**Cross-platform mobile app for buyers, donors and sellers, with an administrative dashboard.** Q09–Q18, Q31–Q37, Q43–Q55. See the [release scope](06-mvp-scope.md) for timing.

## Who can do what

| Person | Capabilities |
|---|---|
| Guest | Browse, search and view products without signing in. |
| Registered adult | Save favorites, searches and preferences. Offer multiple sign-in paths. |
| Phone-verified adult | Message, make offers, buy, sell, request inspections, donate or request a donation. |
| Approved merchant | Publish discounted inventory with original prices after business review. |
| Shop operator | Receive and label items, inspect, manage listings, assemble orders, record cash and hand over packages. |
| Administrator | Review accounts and listings, handle reports, disputes, exceptions and settlement records. |

Adults 18+ only for accounts initially, pending local review. Parents can list children’s clothing. Phone access proves neither identity nor age. Avoid routine identity document collection unless justified. Decide age checks and business documentation before launch.

Prioritize phone registration. Consider email, Google and later Apple sign-in. Require phone verification regardless of sign-in method for transactions, including donations. Evaluate Palestinian users with +970 and +972 numbers, account recovery and accessible alternatives. Avoid repeated verification on ordinary trusted sessions. See [verification research](09-research-and-validation.md).

Use an alias for individuals and a platform-specific shop name for merchants. Show seller type, general area, verification, ratings, completed sale count and active listings. Keep real names, numbers, business identity and exact addresses private by default. Disclose required business information and necessary delivery details only under the approved policy. Recognizable goods can reveal identity.

## Create a listing

Let shop owners list personal clothing separately from shop inventory. Show buyers which type of listing they are viewing. Apply individual rules to personal items and merchant rules to all shop stock, regardless of the editing mode.

1. Choose **للبيع** or **للتبرع**, category and condition. For a sale, select self-service or request management.
2. Add real photographs, description, defects and measurements. Show category-specific illustrated instructions.
3. Add sizes, colors, quantities and optional variation-specific prices and photographs. Use one measurement set per size only for the same cut and dimensions.
4. Set price and negotiation preference. For merchants, record reference price and calculated discount. For donations omit prices and offers.
5. Select available drop-off, courier, pickup and management options. Show the expected proceeds and charges. Preview and submit for moderation.

Default to simple mode for individuals and advanced mode for merchants. Both can switch. Track units separately for every size and color combination. Support a quick stock adjustment for a physical shop sale using **تم البيع خارج التطبيق**. This applies to independently sold inventory and must not bypass an existing platform order.

### Buyer inspection status

Show the buyer when the seller confirms the request and reserves the selected item for them. Keep other buyers from purchasing that item through inspection and the short decision period that follows. Show the report, decision deadline and options to proceed or decline. Keep the 10-minute checkout countdown separate.

### Eligibility and condition

- Allow clean, wearable everyday, formal, occasion, wedding, traditional Palestinian, children’s and sports clothing, shoes, bags, accessories, hijabs and scarves.
- Socks and permitted underwear must be new and sealed. **Exclude bras and swimwear entirely**, including new goods and donations.
- Allow altered or repaired clothing with measurements and full disclosure. Reject unhygienic, unusable, misleading and counterfeit items. Unbranded goods are eligible.
- Use the same quality rules for donations. Free items receive the same respectful presentation as paid items.

| Condition | Arabic | Meaning |
|---|---|---|
| New with tags | جديد مع التاغ | Unworn with original tags |
| New without tags | جديد بدون تاغ | Unworn, tags removed |
| Worn once | لبسة واحدة | Worn on one occasion |
| Like new | كالجديد | No noticeable signs of use |
| Excellent | ممتاز | Minimal signs of use |
| Good | جيد | Noticeable wear, fully usable |
| Fair | مقبول | Visible wear or disclosed minor flaws |

Require explicit disclosure of stains (بقع), tears (تمزقات), fading (بهتان اللون), missing buttons, broken zippers, alterations, repairs and other defects, or **لا يوجد عيوب معروفة**. Require photographs of visible flaws regardless of grade.

### Photography and measurements

Use flat arrangements, hangers, mannequins and authorized illustrative catalog images. Require at least one actual-item photo. Label catalog images. Exclude personal photographs, selfies, identifying information, contact details and misleading edits. Remove embedded location data. Clarify treatment of licensed modeled catalog images before publication.

The following category map is a starting specification. Test with local sellers before finalizing it. Measurements are in centimeters. Distinguish flat width from circumference in both the label and diagram. Support letter sizes, European, UK and US sizes, child age, shoe sizes, custom sizing and **فري سايز**.

| Category | Primary, required | Detailed, optional |
|---|---|---|
| Shirts and T-shirts | Chest width, length | Shoulder width, sleeve |
| Trousers and jeans | Waist, inseam | Hip, thigh, rise |
| Dresses | Chest, waist, length | Hip, shoulder, sleeve |
| Skirts | Waist, length | Hip, hem width |
| Jackets | Chest width, length | Shoulders, sleeves |
| Abayas | Length, chest width | Sleeves, shoulders |
| Children’s garments | Relevant width and length | Other relevant dimensions |
| Shoes | Labeled size | Inside length and width |
| Bags | Width and height | Depth and strap length |
| Scarves and hijabs | Length and width | None required beyond these |

Sample flat chest guide in Arabic — **قِس المسافة من تحت الإبط إلى الإبط الآخر والقطعة مفرودة.** Later, let buyers save measurements of garments they like and compare them with listings. Present results as estimates.

## Search and Arabic experience

Use a right-to-left layout, Arabic-first copy, shekels, centimeters, both ٠١٢٣ and 0123, and English brand search. Keep translations separate so additional languages can follow. Use plain standard Arabic for fees, instructions, policy and navigation. Use warm Palestinian phrasing for greetings and optional promotions, for example **أهلاً وسهلاً فيك!**

Offer categories, search and an optional personalized feed without compulsory preference setup. Include individual sellers, merchant clearance, new arrivals, nearby items, worn once, new with tags, inspected, under ₪50, donations, recently viewed and suggested items. Avoid dominance by a single shop.

Filters include category, price, size, garment measurements, condition, color, brand, location, seller type, sale or donation, inspection, negotiability and discount. Start with rules and Arabic synonym groups such as بنطلون / بنطال, جاكيت / جاكيتة / سترة, حذاء / كندرة / جزمة, تيشيرت / تي شيرت / T-shirt and فستان عرس / فستان زفاف.

Launch with private saved searches, matching alerts, favorites and price drops. Later allow public wanted posts with budget, area, size, condition and color, linked to available items. Never publish donation requests.

## Messaging, feedback and moderation

Combine structured questions, measurement and photo requests, formal offers and restricted text chat. Sample prompts include **هل القطعة متوفرة؟**, **ممكن صورة إضافية؟** and **شو قياسات القطعة؟**. Keep added photographs on the listing. Initially exclude voice, video, documents and external links in chat.

Detect obvious contact sharing in Arabic and Latin scripts, including phone formats, links, usernames, email and messaging requests. Apply the policy to text, profiles, listings, images and reviews. Preserve ordinary measurements and prices. Give a helpful warning and edit option, review repeat incidents and allow appeals. Human review handles images initially. Later consider automatic text extraction. No guarantee of perfect prevention.

Review the first three individual listings, merchant accounts and initial merchant listings. Apply basic checks to subsequent listings, hold suspicious content and review previously penalized sellers. Staff publish managed stock. Allow **الإبلاغ عن المنتج**. Pilot staff may review every listing. Verify suspicious high-value brand claims separately from garment condition.

Distinguish **بائع موثّق** from **منتج مفحوص**. Allow feedback from verified transactions only. Keep submissions hidden until both respond or the proposed seven-day period ends. Publish seller feedback on accuracy, condition, communication, preparation and overall experience. Allow public replies and review challenges. Keep buyer feedback internal, separate documented reliability from subjective opinion and never penalize a legitimate return. Exclude personal details and donation activity. Assess courier performance separately.

## Notifications and account views

Include a read/unread inbox and mobile notifications for orders, messages, offers, payouts, inventory, collection, disputes, donations, discovery and account security. Offer category preferences, quiet hours and optional digests. Hide sensitive financial and donation details on the lock screen by default. No unsolicited WhatsApp marketing.

Use email for recovery or reports where available. Evaluate WhatsApp for verification and essential alerts, SMS later if viable. The seller view shows **الرصيد المعلّق**, **المبلغ المستحق**, **الدفعة القادمة**, **إجمالي المبيعات**, **العمولات والرسوم** and **سجل الدفعات**. Include a clear order history, inspection report, return and complaint actions.
