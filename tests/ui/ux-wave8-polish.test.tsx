// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { GroupControls } from '../../src/web/components/admin/GroupControls';
import { OrdersQueue } from '../../src/web/components/admin/OrdersQueue';
import { GoogleAccess } from '../../src/web/components/auth/GoogleAccess';
import { BuyerOrderItem } from '../../src/web/components/cart/BuyerOrderItem';
import { InspectionsCard } from '../../src/web/components/cart/InspectionsCard';
import { DeliveryOptionCards } from '../../src/web/components/listings/create/DeliveryOptionCards';
import { ListingCard } from '../../src/web/components/listings/ListingCard';
import { SellerListingRow } from '../../src/web/components/listings/mine/SellerListingRow';
import { cardClass } from '../../src/web/components/ui/Card';
import { MyListingsPage } from '../../src/web/pages/MyListingsPage';

const USER = {
  id: 'usr_w8', aliasName: 'ليان', area: 'جنين', role: 'user' as const,
  phoneMasked: '+9705***123', phoneVerified: true, isAdultConfirmed: true,
  isApprovedMerchant: false, merchantApplicationStatus: 'none' as const, shopName: null, isFlagged: false,
};

const wrap = (ui: React.ReactNode, path = '/') => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
  </QueryClientProvider>
);

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

it('renders a single native Google button without iframe and handles popup_closed and popup_failed_to_open', async () => {
  let capturedConfig: { callback?: (r: { access_token?: string }) => void; error_callback?: (e: { type?: string }) => void } = {};
  const requestAccessToken = vi.fn();
  const initTokenClient = vi.fn((cfg) => {
    capturedConfig = cfg;
    return { requestAccessToken };
  });
  vi.stubGlobal('google', { accounts: { oauth2: { initTokenClient } } });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: null, googleClientId: 'cid.apps.googleusercontent.com' });
    return Response.json({ user: { ...USER, googleLinked: true } });
  }));

  const { container } = render(wrap(<GoogleAccess variant="primary" />, '/auth'));
  const btn = await screen.findByRole('button', { name: 'الدخول بحساب Google' });
  await waitFor(() => expect(btn).toBeEnabled());
  expect(container.querySelector('iframe')).toBeNull();

  // Synchronous popup trigger inside click
  fireEvent.click(btn);
  expect(initTokenClient).toHaveBeenCalledWith(expect.objectContaining({
    client_id: 'cid.apps.googleusercontent.com',
    scope: 'openid email profile',
  }));
  expect(requestAccessToken).toHaveBeenCalledTimes(1);

  // Closing the popup leaves no error alert
  capturedConfig.error_callback?.({ type: 'popup_closed' });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  // Blocked popup shows Arabic recovery guidance
  fireEvent.click(btn);
  capturedConfig.error_callback?.({ type: 'popup_failed_to_open' });
  expect(await screen.findByRole('alert')).toHaveTextContent(/حظر المتصفح نافذة Google المنبثقة/);
});

it('uses clear Arabic labels and honest sentNow feedback in GroupControls and gates OrdersQueue to shop_pickup', async () => {
  let reminderResponse: { sentNow?: number[] } = { sentNow: [] };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(reminderResponse)));

  render(wrap(<GroupControls groupId="grp_d7a74368" isConsolidatedGroup={false} />));
  expect(screen.getByText('مهلة استلام المشتري من المحل')).toBeVisible();
  expect(screen.queryByText(/مجموعة التجميع/)).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'إرسال تذكير بالاستلام' }));
  expect(await screen.findByText(/لا يوجد تذكير مستحق حالياً/)).toBeVisible();

  reminderResponse = { sentNow: [2] };
  fireEvent.click(screen.getByRole('button', { name: 'إرسال تذكير بالاستلام' }));
  expect(await screen.findByText('أُرسل تذكير الاستلام للمشتري.')).toBeVisible();
  cleanup();

  // OrdersQueue shows GroupControls for shop_pickup at_hub only, never direct_courier
  const baseOrder = {
    id: 'ord_courier', checkoutGroupId: 'grp_11112222', sellerId: 's1', sellerChannel: 'personal' as const,
    serviceMode: 'self' as const, sellerDisplayName: 'أحمد',
    sellerArea: 'جنين', sellerPhone: null, buyerId: 'b1', buyerAlias: 'ندى', buyerPhone: null,
    fulfillmentMethod: 'direct_courier' as const, status: 'ready_for_handover' as const,
    custodyStatus: 'at_hub' as const, paymentStatus: 'outstanding' as const,
    subtotalAgorot: 5000, deliveryFeeAgorot: 2000, isDisputed: false, disputeReason: null, isParcelIncomplete: false,
    confirmByAt: '2026-12-30T11:00:00.000Z', readyByAt: '2026-12-30T12:00:00.000Z',
    collectionExpiresAt: '2027-01-05T12:00:00.000Z', createdAt: '2026-12-30T10:00:00.000Z',
    delivery: null, items: [{ id: 'oi1', titleArSnapshot: 'جاكيت', sizeLabel: 'M', colorAr: 'أزرق', quantity: 1, unitPriceAgorot: 5000, lineTotalAgorot: 5000 }],
  };
  render(wrap(
    <OrdersQueue
      open={{ orders: [baseOrder], total: 1, loadMore: undefined, isLoadingMore: false }}
      finished={{ orders: [], total: 0, loadMore: undefined, isLoadingMore: false }}
      staffReceipts={false}
    />,
  ));
  expect(screen.queryByRole('button', { name: 'إرسال تذكير بالاستلام' })).not.toBeInTheDocument();
});

it('explains multi-select delivery options clearly on /sell', () => {
  render(wrap(<DeliveryOptionCards value={['shop_pickup', 'courier_delivery']} onChange={vi.fn()} />));
  expect(screen.getByText(/يمكنك تفعيل الخيارين معاً/)).toBeVisible();
  expect(screen.getByText(/تُسلّمها للمحل بجنين/)).toBeVisible();
  expect(screen.getByText(/يستلمها المندوب منك/)).toBeVisible();
});

it('places active listings above finished seller orders, adds a section heading, and hides invalid listing actions', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: USER });
    if (url.startsWith('/api/shop')) return Response.json({ shop: null, contact: { phone: null, whatsapp: null } });
    if (url.startsWith('/api/orders/seller')) {
      return Response.json({
        items: [{
          id: 'ord_done', checkoutGroupId: 'grp_done', sellerId: USER.id, sellerChannel: 'personal',
          serviceMode: 'self', fulfillmentMethod: 'shop_pickup', status: 'completed',
          subtotalAgorot: 5000, sellerProceedsAgorot: 4750, confirmByAt: '2026-12-30T10:00:00.000Z',
          readyByAt: '2026-12-30T12:00:00.000Z', createdAt: '2026-12-30T09:00:00.000Z',
          items: [{ id: 'oi1', titleArSnapshot: 'قميص قديم', sizeLabel: 'M', colorAr: 'أزرق', quantity: 1, unitPriceAgorot: 5000, lineTotalAgorot: 5000 }],
        }],
      });
    }
    if (url.startsWith('/api/seller/listings')) {
      return Response.json({
        items: [
          {
            id: 'lst_pending', listingType: 'sale', sellerChannel: 'personal', serviceMode: 'self',
            titleAr: 'معطف بانتظار المراجعة', category: 'jackets', area: 'جنين', sizeLabel: 'M', colorAr: 'أسود',
            priceAgorot: 12000, expectedProceedsAgorot: 11400, moderationStatus: 'pending_review', isInspected: false,
            variants: [{ id: 'v1', sizeLabel: 'M', colorAr: 'أسود', physicalStock: 1, activeReservedQty: 0, availableStock: 1, variantPriceAgorot: null }],
          },
          {
            id: 'lst_sold', listingType: 'sale', sellerChannel: 'personal', serviceMode: 'self',
            titleAr: 'قميص مباع', category: 'tops', sizeLabel: 'M', colorAr: 'أبيض',
            priceAgorot: 5000, expectedProceedsAgorot: 4750, moderationStatus: 'active', isInspected: false,
            variants: [{ id: 'v2', sizeLabel: 'M', colorAr: 'أبيض', physicalStock: 0, activeReservedQty: 0, availableStock: 0, variantPriceAgorot: null }],
          },
        ],
      });
    }
    return Response.json({ items: [] });
  }));

  render(wrap(<MyListingsPage />, '/my-listings'));
  const listHeading = await screen.findByRole('heading', { name: /قطعك المعروضة/ });
  const pendingTitle = await screen.findByText('معطف بانتظار المراجعة');
  const historySummary = screen.getByText((_c, el) => el?.tagName === 'SUMMARY' && /سجل طلبات الشراء السابقة/.test(el.textContent ?? ''));

  // Finished order history sits BELOW active listings
  expect(listHeading.compareDocumentPosition(pendingTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(pendingTitle.compareDocumentPosition(historySummary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  // Sold-out listing is folded under قطع مباعة أو مؤرشفة
  expect(screen.getByText('قميص مباع')).not.toBeVisible();
  expect(screen.getByText((_c, el) => el?.tagName === 'SUMMARY' && /قطع مباعة أو مؤرشفة/.test(el.textContent ?? ''))).toBeVisible();
  cleanup();

  // Action hygiene on pending_review (no تجديد مجاني) and sold-out (no تعديل / menu)
  const { rerender } = render(wrap(
    <SellerListingRow
      listing={{
        id: 'lst_p', sellerChannel: 'personal', editorMode: 'simple', listingType: 'sale', serviceMode: 'self',
        category: 'jackets', titleAr: 'معطف قيد المراجعة', priceAgorot: 12000, regularPriceAgorot: null,
        discountPct: null, feeRateBps: 500, expectedFeeAgorot: 600, expectedProceedsAgorot: 11400,
        privateMinPriceAgorot: null, moderationStatus: 'pending_review', moderationNote: null, isInspected: false,
        expiresAt: '2027-02-01T00:00:00.000Z', createdAt: '2026-12-30T18:00:00.000Z', thumbUrl: null,
        variants: [{ id: 'v1', sizeLabel: 'M', colorAr: 'أسود', physicalStock: 1, activeReservedQty: 0, availableStock: 1, variantPriceAgorot: null }],
      }}
    />,
  ));
  expect(screen.getByRole('button', { name: 'تعديل' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'تجديد مجاني' })).not.toBeInTheDocument();

  rerender(wrap(
    <SellerListingRow
      listing={{
        id: 'lst_s', sellerChannel: 'personal', editorMode: 'simple', listingType: 'sale', serviceMode: 'self',
        category: 'tops', titleAr: 'قميص مباع', priceAgorot: 5000, regularPriceAgorot: null,
        discountPct: null, feeRateBps: 500, expectedFeeAgorot: 250, expectedProceedsAgorot: 4750,
        privateMinPriceAgorot: null, moderationStatus: 'active', moderationNote: null, isInspected: false,
        expiresAt: '2027-02-01T00:00:00.000Z', createdAt: '2026-12-30T18:00:00.000Z', thumbUrl: null,
        variants: [{ id: 'v2', sizeLabel: 'M', colorAr: 'أبيض', physicalStock: 0, activeReservedQty: 0, availableStock: 0, variantPriceAgorot: null }],
      }}
    />,
  ));
  expect(screen.queryByRole('button', { name: 'تعديل' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /المزيد/ })).not.toBeInTheDocument();
});

it('removes em-dashes and duplicate single-item lines on /orders and removes image outline on ListingCard', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ shop: null, contact: { phone: null, whatsapp: null } })));
  const { container } = render(wrap(
    <>
      <InspectionsCard
        inspections={[{
          id: 'ins_1', thumbUrl: '/tray.jpg', listingId: 'l1', variantId: 'v1', listingTitle: 'صواني تقديم', sizeLabel: '40', colorAr: 'خشبي',
          status: 'requested', feeAgorot: 500, finding: null, feePayer: null, feeCollectionStatus: 'pending',
          feeReceiptRef: null, fulfillmentExpiresAt: null, decisionExpiresAt: null, reportNotes: null, createdAt: '2026-12-30T10:00:00.000Z',
        }]}
        nowMs={Date.parse('2026-12-30T10:05:00.000Z')}
        userId={USER.id}
        onProceed={vi.fn()}
        onDeclined={vi.fn()}
      />
      <BuyerOrderItem
        order={{
          id: 'ord_single', checkoutGroupId: 'grp_s', sellerId: 's1', sellerChannel: 'personal',
          serviceMode: 'self', fulfillmentMethod: 'shop_pickup', status: 'cancelled',
          subtotalAgorot: 2500, confirmByAt: '2026-12-30T10:00:00.000Z', readyByAt: '2026-12-30T12:00:00.000Z',
          createdAt: '2026-12-30T09:00:00.000Z',
          items: [{ id: 'oi1', listingId: 'l1', titleArSnapshot: 'فستان صيفي', sizeLabel: 'M', colorAr: 'أزرق', quantity: 1, unitPriceAgorot: 2500, lineTotalAgorot: 2500 }],
        }}
        onCancelled={vi.fn()}
      />
      <ListingCard
        item={{
          id: 'lst_card', sellerChannel: 'personal', listingType: 'sale', serviceMode: 'self',
          category: 'tops', titleAr: 'بلوزة', descriptionAr: 'بلوزة قطنية', brand: null,
          colorAr: 'أبيض', sizeLabel: 'M', sizeType: 'letter', condition: 'like_new',
          isSealed: false, noKnownDefects: true, defects: [], defectDetails: null, measurements: {},
          priceAgorot: 5000, regularPriceAgorot: null, discountPct: null, isNegotiable: false,
          fulfillmentOptions: ['shop_pickup'], area: 'جنين', moderationStatus: 'active', isInspected: false, hasCatalogPhoto: false,
          expiresAt: '2027-02-01T00:00:00.000Z', createdAt: '2026-12-30T18:00:00.000Z',
          photos: [{ id: 'p1', thumbUrl: '/t.jpg', displayUrl: '/d.jpg', width: 400, height: 500 }],
          variants: [], seller: { id: 's1', displayName: 'س', area: 'جنين', sellerChannel: 'personal', isVerifiedMerchant: false, completedSalesCount: 1, activeListingsCount: 1 },
        }}
      />
    </>,
  ));

  await waitFor(() => expect(screen.getByText(/صواني تقديم/)).toBeVisible());
  expect(screen.getByRole('link', { name: /صواني تقديم/ }).querySelector('img')).toHaveAttribute('src', '/tray.jpg');
  expect(container.textContent).not.toContain('—');
  // Single-item order appears once, not duplicated as a bullet list item
  expect(screen.getAllByText(/فستان صيفي/)).toHaveLength(1);
  // Card photo disables img outline so container ring renders cleanly
  const img = container.querySelector('img[src="/t.jpg"]');
  expect(img).toHaveClass('outline-none');
});

it('keeps mixed active and history seller records strictly separated above and below listings, reveals deep-linked history past cap 6, and aligns inset Card padding', async () => {
  expect(cardClass('inset')).toContain('p-inset-pad');
  expect(cardClass('inset')).toContain('rounded-[18px]');

  const finishedOrders = Array.from({ length: 8 }, (_, idx) => ({
    id: `ord_done_${idx + 1}`,
    checkoutGroupId: `grp_done_${idx + 1}`,
    sellerId: USER.id,
    sellerChannel: 'personal',
    serviceMode: 'self',
    fulfillmentMethod: 'shop_pickup',
    status: 'completed',
    subtotalAgorot: 5000,
    sellerProceedsAgorot: 4750,
    confirmByAt: '2026-12-30T10:00:00.000Z',
    readyByAt: '2026-12-30T12:00:00.000Z',
    createdAt: '2026-12-30T09:00:00.000Z',
    items: [{ id: `oi_${idx + 1}`, titleArSnapshot: `قطعة سابقة ${idx + 1}`, sizeLabel: 'M', colorAr: 'أزرق', quantity: 1, unitPriceAgorot: 5000, lineTotalAgorot: 5000 }],
  }));

  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: USER });
    if (url.startsWith('/api/shop')) return Response.json({ shop: null, contact: { phone: null, whatsapp: null } });
    if (url.startsWith('/api/orders/seller')) {
      return Response.json({
        items: [
          {
            id: 'ord_active', checkoutGroupId: 'grp_active', sellerId: USER.id, sellerChannel: 'personal',
            serviceMode: 'self', fulfillmentMethod: 'shop_pickup', status: 'confirmed_preparing',
            subtotalAgorot: 9000, sellerProceedsAgorot: 8550, confirmByAt: '2026-12-31T10:00:00.000Z',
            readyByAt: '2026-12-31T12:00:00.000Z', createdAt: '2026-12-30T11:00:00.000Z',
            items: [{ id: 'oi_act', titleArSnapshot: 'طلب نشط', sizeLabel: 'M', colorAr: 'أسود', quantity: 1, unitPriceAgorot: 9000, lineTotalAgorot: 9000 }],
          },
          ...finishedOrders,
        ],
      });
    }
    if (url.startsWith('/api/offers')) {
      return Response.json({
        items: [
          { id: 'off_act', listingId: 'l1', variantId: 'v1', sellerId: USER.id, buyerId: 'b1', listingTitle: 'عرض نشط', sizeLabel: 'M', offeredPriceAgorot: 4000, counterPriceAgorot: null, agreedPriceAgorot: null, status: 'pending', turn: 'seller', expiresAt: '2027-01-01T00:00:00.000Z', acceptedCheckoutExpiresAt: null, consumedAt: null },
          { id: 'off_old', listingId: 'l1', variantId: 'v1', sellerId: USER.id, buyerId: 'b1', listingTitle: 'عرض قديم', sizeLabel: 'M', offeredPriceAgorot: 3000, counterPriceAgorot: null, agreedPriceAgorot: null, status: 'rejected', turn: 'seller', expiresAt: '2026-12-20T00:00:00.000Z', acceptedCheckoutExpiresAt: null, consumedAt: null },
        ],
      });
    }
    if (url.startsWith('/api/seller/inspections')) {
      return Response.json({
        items: [
          { id: 'ins_act', listingId: 'l1', variantId: 'v1', listingTitle: 'فحص نشط', sizeLabel: 'M', colorAr: 'أسود', status: 'requested', feeAgorot: 500, finding: null, feePayer: null, feeCollectionStatus: 'pending', feeReceiptRef: null, fulfillmentExpiresAt: null, decisionExpiresAt: null, reportNotes: null, createdAt: '2026-12-30T11:00:00.000Z' },
          { id: 'ins_old', listingId: 'l2', variantId: 'v2', listingTitle: 'فحص قديم', sizeLabel: 'L', colorAr: 'بيج', status: 'declined', feeAgorot: 500, finding: 'match', feePayer: 'requester', feeCollectionStatus: 'collected_cash', feeReceiptRef: null, fulfillmentExpiresAt: null, decisionExpiresAt: null, reportNotes: null, createdAt: '2026-12-30T08:00:00.000Z' },
        ],
      });
    }
    if (url.startsWith('/api/seller/listings')) {
      return Response.json({
        items: [{
          id: 'lst_live', listingType: 'sale', sellerChannel: 'personal', serviceMode: 'self',
          titleAr: 'قطعة متاحة', category: 'tops', sizeLabel: 'M', colorAr: 'أبيض',
          priceAgorot: 7000, expectedProceedsAgorot: 6650, moderationStatus: 'active', isInspected: false,
          variants: [{ id: 'v1', sizeLabel: 'M', colorAr: 'أبيض', physicalStock: 1, activeReservedQty: 0, availableStock: 1, variantPriceAgorot: null }],
        }],
      });
    }
    return Response.json({ items: [] });
  }));

  render(wrap(<MyListingsPage />, '/my-listings?orderId=ord_done_8'));
  const activeOrdersHeading = await screen.findByRole('heading', { name: /طلبات الشراء الواردة \(\s*1\s*\)/ });
  const listHeading = await screen.findByRole('heading', { name: /قطعك المعروضة/ });
  const historyOrdersSummary = await screen.findByText((_c, el) => el?.tagName === 'SUMMARY' && /سجل طلبات الشراء السابقة/.test(el.textContent ?? '') && /8/.test(el.textContent ?? ''));
  const historyOffersSummary = await screen.findByText((_c, el) => el?.tagName === 'SUMMARY' && /عروض سابقة/.test(el.textContent ?? ''));
  const historyInspectionsSummary = await screen.findByText((_c, el) => el?.tagName === 'SUMMARY' && /فحوصات سابقة/.test(el.textContent ?? ''));

  expect(activeOrdersHeading.compareDocumentPosition(listHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(listHeading.compareDocumentPosition(historyOrdersSummary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(listHeading.compareDocumentPosition(historyOffersSummary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(listHeading.compareDocumentPosition(historyInspectionsSummary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByText((_c, el) => el?.tagName === 'SUMMARY' && /طلبات سابقة أو ملغاة/.test(el.textContent ?? ''))).toBeNull();

  // Deep-linked 8th finished order (past cap 6) is rendered and visible inside opened history
  const target = document.getElementById('seller-order-ord_done_8');
  expect(target).not.toBeNull();
  expect(target).toBeVisible();
});
