# Design System: Monochrome Marketplace with an Olive Accent

Single visual contract for **سوق جنين للملابس** (`src/web/`). Implemented in Tailwind v4 `@theme` inside [src/web/index.css](src/web/index.css).

## 1. Visual Character
Near-white canvas and near-black ink, like a high-end fashion store: the clothing photos carry the colour. Olive marks identity, trust and success only; terracotta marks shop discounts; plum marks private donations; slate-blue marks inspected items. Depth comes from layered soft shadows, never box-in-box borders. Zero taglines, zero redundant helper paragraphs, zero duplicate disclaimers: if a screen needs explanatory text to make sense, fix the layout.

**Colour roles.** `ink` = actions, selection, focus (primary buttons, active nav, chips, switches, focus rings). `brand` (olive) = logo, avatars, verified badges, success notices, order progress. Never use `brand` for a primary button or a selected state.

## 2. Color Tokens (`@theme`)
Use utility classes derived from `@theme` tokens. **Never** write raw `[#hex]` classes or Tailwind `emerald-*`/`stone-*`/`red-800` overrides in components.

| Token | Value | Role |
|---|---|---|
| `canvas` | `#fafaf8` | Page background (tier 0) |
| `surface` | `#ffffff` | Cards, inputs, modals (tier 1+) |
| `sunken` | `#f0f0ec` | Stat tiles, segmented control tracks |
| `line` | `#e7e7e3` | Structural dividers & default border color |
| `line-strong` | `#d0d0ca` | Input rings, secondary button rings |
| `ink` / `ink-hover` | `#141414` / `#2e2e2c` | Primary text, primary buttons, selected states, focus rings |
| `ink-muted` | `#52524e` | Secondary text (≥ 7:1 on canvas) |
| `brand` / `brand-hover` / `brand-soft` | `#2f5d46` / `#234836` / `#ebf2ee` | Logo, avatars, verified badges, success notices, order progress |
| `accent` / `accent-soft` | `#b0412a` / `#fbeeea` | Shop deals, positive nonzero holds/warnings |
| `donation` / `donation-soft` | `#6b4e71` / `#f4eef6` | Private donations (replaces emerald/stone) |
| `info` / `info-soft` | `#1d5b79` / `#e7f2f7` | Inspected badge, informational states |
| `danger` / `danger-soft` | `#9b1c1c` / `#fdf0ef` | Destructive actions, errors, overdue alerts |

## 3. Radii (Concentric Rule)
Outer radius = inner radius + padding.
- `rounded-control` (`10px`): inputs, segments. Buttons, chips, the search field and nav pills use `rounded-full`.
- `rounded-tile` (`14px`): stat tiles and read-only key/value boxes without nested controls; segmented-control track (`10px + 4px = 14px`).
- `rounded-card` (`20px`): section cards (`p-5 sm:p-6`).
- Inset panel holding controls (avoid when `<fieldset>` + `divide-y` works): `p-3 rounded-[22px]`.

## 4. Elevation & Borders
- Base rule: `*, ::before, ::after { border-color: var(--color-line); }` (fixes Tailwind v4 default `currentColor` black borders).
- **Tier 0 (`bg-canvas`):** page canvas.
- **Tier 1 (`bg-surface rounded-card shadow-card`):** section cards (no decorative border).
- **Tier 2 (`shadow-raised`):** sticky summaries, active detail panes, floating tablet dock, dialogs.
- **Dock (`bg-surface/90 backdrop-blur shadow-dock`):** mobile bottom dock.
- **Images:** `outline outline-1 -outline-offset-1 outline-black/10`.

## 5. Typography & Numerals
- Self-hosted **IBM Plex Sans Arabic** (`400`, `500`, `600`, `700`) via `@fontsource/ibm-plex-sans-arabic` — no Google Fonts CDN. `src/web/lib/fonts.css` lists only the WOFF2 subsets in use and is imported statically from `src/web/main.tsx` to prevent delayed font-swap reflow on first load.
- Scale: `text-display` (28/36, hero/money spotlight), `text-title` (22/32, page `h1`), `text-heading` (18/28, card `h2`), `text-subhead` (15/24, `h3`/labels/buttons), `text-body` (15/26), `text-caption` (13/20, floor for body/helper text — **no `text-[11px]`**), `text-micro` (12/18, badges & dock labels only).
- **Western digits (`0-9`) everywhere** using `ar-PS-u-nu-latn` and `Asia/Hebron`. Keep `normalizeDigits()` on inputs so Arabic-Indic input still works.
- Wrap all currency, phone numbers, IDs, percentages next to text, and mixed Latin/Arabic strings in `<bdi dir="ltr" className="tabular-nums">` or `<Money>`. Never render raw agorot integers.

## 6. Controls & Motion
- **Buttons:** `primary` (near-black `ink`), `secondary` (white + `line-strong` ring), `tonal` (`sunken`), `ghost`, `danger`. All share `min-h-11`, `rounded-full` (pill), and labels wrap instead of overflowing when the reader enlarges text, `transition-[transform,background-color,box-shadow] duration-160 ease-out-strong active:scale-[0.96]`. Disabled buttons use `bg-sunken text-ink-muted shadow-none` (no washed-out opacity slabs) plus a short reason line when needed.
- **Long forms:** the submit button stays active. Pressing it marks every unanswered question with a message and `aria-invalid`, and moves focus to the first one. A disabled button cannot say what is missing. Required choices start empty, so nobody publishes a guess. Unfinished listings are kept in `sessionStorage` for this tab only, and signing out removes them.
- **Spacing:** the parent sets the gaps (`space-y-*`, `gap-*`). Never put a margin class such as `m-0` or `mb-2` on a direct child: it cancels the parent's gap, and Tailwind's reset already removes default margins. `tests/mobile/spacing.spec.ts` checks every main route.
- **Large text:** every page must fit 360px at 200% text size (`tests/mobile/large-text.spec.ts`). For tiles use `grid-cols-[repeat(auto-fit,minmax(min(100%,8.25rem),1fr))]`, never a fixed column count on phones.
- **Width rule:** full width `< 640px`, `sm:w-auto` start-aligned `>= 640px` (plus `sm:justify-self-start` inside grids).
- **Inputs & Selects:** white `bg-surface` fill (never beige), `ring-1 ring-inset ring-line-strong`, `focus:ring-2 focus:ring-ink`. Keep `16px` below `1024px`. Selects use `appearance-none pe-10` with an `end-3` `ChevronDown`.
- **Segmented control:** `appearance="track"` (default): `bg-sunken p-1 rounded-[14px]` track, active item `bg-surface shadow-segment text-ink font-semibold`, for forms and sections. `appearance="chips"`: separate pills that scroll sideways, active `bg-ink text-canvas`, for browsing categories.
- **Switches:** `role="switch"` toggle at inline end of a bounded row (`max-w-2xl divide-y`).
- **Card → product transition:** `ListingCard` primes the product query with the card's data, navigates inside `runViewTransition()`, which names the card photo `listing-photo` (`LISTING_PHOTO_TRANSITION`) only while the animation runs and ignores a second start meanwhile. The primed copy is marked old, so the product page still fetches the latest (`src/web/lib/view-transition.ts`), so the photo grows into the product gallery. Safari and iPhone browsers (the animation can crash their page), browsers without the View Transitions API, and reduced-motion users get a plain navigation. Ctrl/⌘/middle clicks are left to the browser.
- **Photos:** use `FadeInImage` for listing photos; it fades in once loaded, shows already-cached images at once, fades again when `src` changes and shows its `fallback` if the file fails. The product gallery keeps the cached card thumbnail underneath while the larger photo loads.
- **Small motions:** named in `index.css`. `animate-reveal` for an answer, an error or an opened section (every `<details>` gets it), `animate-count` for a counter that changed, and a fading row (`opacity-50`) while its action runs. They last 150 to 260ms, move only `transform`, `opacity` or `clip-path`, never bounce, and start from hidden with `from` only, so content is never hidden without them.
- **Reduced motion:** global `@media (prefers-reduced-motion: reduce)` rule; icon swaps use `ease-swap`.
- **Safe areas & touch targets:** `viewport-fit=cover`, `env(safe-area-inset-bottom)` on dock/footer, unlayered `:focus-visible` and `< 64rem` `44px` minimum hit areas.

## 7. Navigation Shell
- **Logo:** `BrandMark` (`src/web/components/ui/BrandMark.tsx`): a white shopping bag on a near-black (`ink`) rounded tile, with "ج" cut out of the bag. The ج is an outline taken from IBM Plex Sans Arabic Bold, so the favicon and app icons need no font. The same drawing is `public/favicon.svg`; the PNG app icons are the same mark on a full-bleed `ink` square. The header shows the short name `سوق جنين` (`APP_SHORT_NAME_AR`, also the manifest `short_name`); page titles and the installed app keep the full `سوق جنين للملابس`. The logo is the one identity element in `ink`; olive stays for trust and success.
- **Header (`h-16`, `bg-canvas/85` + blur, hairline bottom border):** olive logo + brand name (zero tagline) + account pill with unread dot (guests get a black `دخول` pill, hidden on `/auth`); desktop primary nav as text links with a black pill for the active one. Header checkout countdown pill when a hold is active. No footer.
- **Bottom dock (`< 1024px`):** always 5 role-consistent items (`تصفح · أضف · إعلاناتي · السلة · حسابي`), `bg-sunken` pill + heavier icon + `font-semibold text-ink` for active state, live badges on cart/account/admin. Centered floating pill dock at `768–1023px`.
- **Account rail / sidebar:** scrollable snap rail on account routes (`< 1024px`), starting with `كشف الحساب` visible; sticky start-side sidebar on `>= 1024px` account routes. The rail hides on `/auth` below 1024px, and the matching rows there hide from 1024px, so each link appears once.
- **1:1 Route Titles:** Nav labels match page `<h1>` text directly.

## 8. Copywriting Standards
- Natural Palestinian/modern Levantine-friendly Arabic without PRD/spec jargon (`نظام التعمية`, `التسعة`, `مجمّعة حسب البائع والقناة`, `استئناف واحد محدد`, `حيثيات`, `في هذه المرحلة التجريبية`).
- Zero leaked English tokens or raw enum keys (`first-device bootstrap`, `admin-web`, `GMV`, `Sell-through`, raw `reason`/`status`/`role`).
- Unified terms: `التصنيفات`, `التصفية`, `خلّيها علينا`, `محل`, `ملغى`, `غير ملبوسة`, `لا توجد عيوب`, `يوجد عيوب`, `بالشيكل` in field labels (never `(₪)`), `العيب غير المعلن`. No Oxford commas before `و`.
- One-line empty states with an icon and a clear next action.

## 9. Browsing & Product Pages
- **Browse (`/`):** search pill + filter button on one row; section tabs (track) + donations link; category chips; a grid of portrait (`aspect-[4/5]`) photo cards, 2 columns on phones, 3 from `sm`, 4 from `lg`. Cards have no box: photo, title, size · condition, price. A photo carries at most one label (shop discount, else donation / shop / managed), at its bottom start corner so it never meets the heart. Trust badges live on the product page. Loading shows `ListingCardSkeleton`, never a text line.
- **Filters:** `CatalogFilterSheet` (a shadcn `Sheet`, `side="adaptive"`): from the bottom on phones and tablets, from the inline end on desktop; position and slide direction switch together. The button's count badge is hidden from screen readers, which hear "تصفية، 2 مفعّلة" instead. Sorting (newest, price) lives inside it (a price order is exact, so the category preference hides), with a town filter that also matches areas inside a town (`matchesArabicTown`). An empty result offers to clear the filters only when that would show items. Its main button shows the live result count.
- **Favourites on cards:** `CardFavoriteButton` (heart at the top inline end of the photo) shows only to users the server lets save (verified phone and age confirmation) and reads the one shared favourites list query, never one status request per card. It stays disabled until that list arrives; a failed save shows its reason under the heart. A saved heart is filled `danger`.
- **Sticky buy bar:** `StickyActionBar` pins the main product action above the dock on phones and tablets and sits inline from `lg`. Pages that use it add `max-lg:pb-20` so the bar never covers content.
- **Product (`/items/:id`):** photo first (edge to edge on phones), then badges, title, price, one line of size · condition · colour, one main action, description, delivery and return rows with icons, a one-line seller row, then measurements and defects. On desktop the info column is sticky.

- **Address and position:** `catalog-address.ts` keeps every browse filter in the page address, so Back, reload and shared links restore them. `useScrollPosition()` opens a new page at its top and returns Back to the same place.
- **Product photos:** `ListingGallery` is a swipe track with a counter; the heart and share buttons sit on the photo (`PHOTO_BUTTON`). A size picker appears only when there is more than one size, and the offer form stays behind "اقترح سعراً".
- **Buy bar states:** the price sits beside the button below `lg`; the answer to "أضف إلى السلة" appears inside the bar, and the button becomes a "عرض السلة" link once the item is in the cart.
- **Cart:** one photo per item, each return rule once, and a "ملخص الطلب" total that follows the delivery choice. Sticky second column from `lg`.
- **Delivery address:** `CheckoutHoldCard` asks for the town, the street with a landmark and an optional second number only when the hold is a delivery. Staff see the address and number on the order until it is completed or cancelled.
- **Buyer's orders:** each order offers "إلغاء الطلب" while `canBuyerCancelOrder` allows it (with a second press to confirm) and a WhatsApp link that already names the order. The shop's address and hours show once above the orders.
- **Favourites (`/favorites`):** the same card shape as browsing, opened from the header heart or the account menu. Saved searches live here too, below the items; "حفظ البحث" on the browse page opens `/favorites?q=…`, where the filled-in form comes first.
- **Page titles:** every account page uses `PageTitle`: the icon the navigation uses for that page, then the `<h1>`.
- **Folded content:** `Disclosure` (a heading with an arrow that turns) for anything needed less often.
- **Sell form (`/sell`):** two headed halves, "مطلوب للنشر" and "اختياري". A question that must be answered has `isRequired`, which adds a red star by CSS, so the label text stays clean. "خيارات متقدمة" only adds optional questions.
- **Messages and notifications:** opening a conversation marks it as read everywhere; the chat on a product page counts as read once it is scrolled into view. A notification opens from anywhere on its card. The account badge counts notifications only, because every message is already one. Text written by members uses `dir="auto"` or `<bdi>`.
- **Loading a page:** `PageLoading` (grey shapes plus one hidden line for screen readers), never bare text.

## 9a. Staff Pages
- **Phone requests:** `PhoneConfirmationCard` shows one row per phone number, refreshed every 5 seconds, with one button per kind of proof (message or call). The page hides the last 4 digits of each number, and the buttons work only after staff type them from the real sender in WhatsApp, together with the 5-digit code from the visitor's message or screen: a matching link proves nothing, because anyone can ask to sign in with another person's number. The visitor's WhatsApp message ends with `/admin?request=<reference>`, which puts that request first and replaces typing the code. The link never confirms anything, and the message never states a phone number, because staff must read the real sender from WhatsApp.
- **Reviews:** `/reviews` holds only the member's own reviews. Buyer records and review challenges live in `/admin`, where staff search by name or part of a phone number and see masked numbers only.
- **Shop details:** `ShopDetailsCard` (admin only) holds the address, hours, numbers and map link. While it is empty the form is open with a one-line reminder. Buyers see the details at checkout, on pickups and in `/help`.
- **Admins:** `AdminsCard` (admin only) lists who runs the marketplace. Adding takes a name and a phone number; the new admin then signs in through WhatsApp once, an admin confirms the number, and they choose a password. Removing an admin or resetting a password takes a second tap. You cannot remove yourself or the number in the server's settings.
- **Orders:** `OrdersQueue` shows orders that need staff; finished ones fold under "طلبات منتهية". `openOrderStep` offers only the step the server would accept now (arrival, then handover) or says who must act. "إغلاق الطلب" (`CloseOrderStep`) ends an unpaid order and asks for the reason. Both lists load 50 orders at a time, and "عرض طلبات أقدم" adds the next 50. Forms open from their button, and the result notice stays above the list because the row moves after a payment. A cash receipt number is optional; the form then sends its own number.
- **Courier cash:** `CourierCashQueue` lists money that is still with couriers, with the total and one button per amount. It is hidden when there is none.
- **Reports:** `Counts` isolates each number under a label like "مفتوحة / محسومة", so the numbers follow the reading order of the label. A four-number summary comes first. Reports with no activity fold into one line that can be opened; the owner-hours report always shows, because staff enter time there.

## 9b. Onboarding (`/auth`, signed out)
- **Shape:** one question per screen in `OnboardingFrame` (`src/web/components/auth/onboarding/`): an olive brand panel on top and a `canvas` sheet with rounded top corners that overlaps it. It always fills the window. In a window at least 640px wide that is wider than it is tall (the `wide:` variant), the panel and the sheet stand side by side, half each, with the text on the right where Arabic reading starts; otherwise the sheet lies under the panel. Text and buttons stay within `max-w-md`. The app header and dock step aside (`isOnboardingView`), also while the account is still loading, so typed input is never lost to a layout switch. A close (×) link in the panel returns to the last page visited (`rememberReturnPath`).
- **Story:** a first visit in a browser opens with four scenes (`src/web/components/auth/story/`): selling, shop deals, pickup and donation. Each has one title and one true fact. The visitor turns the pages (button, back, or a swipe to the right for forward); nothing moves on by itself. "تخطٍّ" leads straight to the phone number, and "كيف يعمل السوق؟" there opens the story again. It is not shown to members or while a sign-in is under way.
- **Story pictures:** cut paper, drawn as SVG components from `paper.tsx`: flat pieces, each with a soft shadow made of see-through copies (blur filters are slow on older phones). People have no faces and wear embroidered clothes; whoever receives a donation is seen only from behind. The panel uses the colour token of the subject. Picture colours live beside the drawings, not in the theme. Each motion runs once and ends in the complete picture.
- **Market intro & Google sign-in:** `MarketIntro` (`بيع، اشتري، وتبرّع`) opens first with a fixed-height brand panel (`flex-1` on the sheet, not the panel). When Google sign-in is configured on the host, the prominent Google card sits on top as the primary option (`الدخول بحساب Google`) with `كيف يعمل السوق؟` directly below it, and the WhatsApp/phone button (`المتابعة برقم الهاتف`) moves below an `أو` divider for members without Google and admins signing in with phone + password (returning guests stay on this entry screen so 1-tap Google stays first; while `/api/auth/me` loads, a reserved skeleton prevents layout jump). When Google is unavailable on the host, phone stays primary automatically. New invited members who tap Google go straight to `GoogleProfileStep` (name pre-filled when clean, Palestinian phone number, town chips, 18+ confirmation — no WhatsApp verification step) and enter atomically via `POST /api/auth/google/complete`. Phone collisions hand off safely to `PhoneStep` with the pending Google banner intact; unknown Google accounts without an invite also use the `PhoneStep` link flow. Google-only accounts keep `phone_verified = 0`, label the number `رقم الهاتف` (instead of `رقم الهاتف الموثّق`) in `AccountHub`, and cannot unlink Google until they verify their phone via WhatsApp once. Admins remain password-only and never link Google.
- **Steps:** Google primary (`MarketIntro` → `GoogleProfileStep` for new invited members → full-olive welcome) or fallback phone path (phone number → confirm: admin password with visibility toggle, unpassworded admin waiting card without self-WhatsApp links, WhatsApp `افتح واتساب` + call link + live dot, or 6-digit `CodeInput` → `ProfileStep` for new accounts with name, town chips with `أخرى`, unticked 18+ box, and `تسجيل الخروج` → `ChoosePasswordStep` for unpassworded admins → full-olive welcome). Returning members go straight to their account. The stitched hem shows the step. Legal links (`شروط الاستخدام` / `سياسة الخصوصية`) appear on the entry, Google profile, and phone screens. A complete phone number gets an olive tick.
- **Glyphs:** Tatreez cross-stitch, drawn as SVG paths in `tatreez.tsx`: a faint diamond-and-cross field behind the panel, a stitched hem line above the sheet that doubles as the progress line (`HemProgress`, sewn one third further at each step), and a ring of stitches around the welcome check. One hero glyph per step: the logo with one line on what the app is, a chat bubble with grey double ticks, the visitor's initial in a white circle, the check seal.
- **Motion:** each step's content slides in from the left (RTL forward), or from the right when the visitor goes back to change the number. The hem sews itself up to the new step. The welcome is the one big moment: the olive panel fills the screen, the ring is sewn stitch by stitch and the check mark is drawn, in under a second. After that nothing moves. The automatic WhatsApp check never changes what is on screen.
- **Hidden on purpose:** the internal sign-in reference. The WhatsApp button carries it, so nobody has to copy it.
- **Post-onboarding edit (`/auth`, signed in):** admins change their password under **تغيير كلمة السر** (`ChangePassword`). `AccountHub` keeps a compact **تعديل البيانات** toggle revealing `EditProfileForm` inline with the shared `TOWNS` + `أخرى` chips (`src/web/components/auth/towns.ts`).
- **Device push (`/notifications`):** `PushToggleRow` appears in `NotificationPrefsCard` only when the server has VAPID enabled and the browser supports `PushManager`. A notification is pushed right after the request that caused it (`deliverQueuedNotifications` in `app.ts`), not when the receiver opens the app; payloads contain lock-screen-safe text only.

## 9c. Help and Legal Pages
- `/help`, `/terms` and `/privacy` open without signing in (`PUBLIC_INFO_ROUTES`), even before a new account finishes its profile. The phone step links the two legal pages in a new tab, so a typed number is kept. State only what the app really does, and change these pages together with the rules in `src/domain/`.

## 10. Components from shadcn/ui
- `components.json` configures the shadcn CLI for right-to-left output. Vendored components live in `src/web/components/ui/shadcn/` (kebab-case files). Our own primitives stay in `src/web/components/ui/` (PascalCase files), so the two never collide on Windows' case-insensitive file system.
- In use: `dropdown-menu` (account menu), `sheet` (filters), `skeleton` (loading). `Direction.Provider dir="rtl"` in `App.tsx` gives Radix the reading direction.
- To add one: `pnpm dlx shadcn@latest add <name>`, then (1) fix the `cn` import to `@web/lib/cn` (the CLI writes `"cn"` and may add a bogus `cn` npm package — remove it), (2) replace shadcn colour names (`bg-popover`, `bg-accent`, `text-muted-foreground`, `bg-primary`, `ring-ring`…) with the tokens above — note shadcn's `accent` means "hover background", ours means "shop discount", (3) use our `Button`, not shadcn's `button.tsx`, (4) use `data-[state=open]:` variants. Never add a shadcn component whose name matches one of our primitives (button, badge, card, select, switch, field, empty).
- Join classes with `cn()` from `src/web/lib/cn.ts` (clsx + tailwind-merge). It knows our custom `text-*`, `rounded-*` and `shadow-*` tokens; add new token names there too, or merges will drop classes.
