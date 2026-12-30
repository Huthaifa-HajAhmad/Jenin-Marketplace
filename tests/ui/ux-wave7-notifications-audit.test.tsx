// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ListingsQueue } from '@web/components/admin/ListingsQueue';
import { InspectionsQueue } from '@web/components/admin/InspectionsQueue';
import { SellerListingRow } from '@web/components/listings/mine/SellerListingRow';
import { SellerOffer } from '@web/components/SellerOffer';
import { ListingSecondaryActions } from '@web/components/listings/ListingBuyPanel';
import { Layout } from '@web/components/Layout';
import { DonationsPage } from '@web/pages/DonationsPage';
import { DisputesPage } from '@web/pages/DisputesPage';
import type { ListingItemDto, OfferDto, SellerOwnListingDto } from '@web/lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function wrap(ui: ReactNode, initialPath = '/') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

it('H4: shows managed drop-off next step and self-serve review copy on pending SellerListingRow', () => {
  const base: SellerOwnListingDto = {
    id: 'l_m', listingType: 'sale', sellerChannel: 'personal', editorMode: 'simple', serviceMode: 'managed',
    titleAr: 'معطف شتوي', category: 'jackets', priceAgorot: 9000, regularPriceAgorot: null, discountPct: null,
    feeRateBps: 2000, expectedFeeAgorot: 1800, expectedProceedsAgorot: 7200, privateMinPriceAgorot: null,
    moderationStatus: 'pending_review', moderationNote: null, isInspected: false, managedIntakeAt: null,
    expiresAt: '2027-02-01T00:00:00.000Z', createdAt: '2026-12-30T10:00:00.000Z', thumbUrl: null,
    variants: [{ id: 'v1', sizeLabel: 'M', colorAr: 'أسود', physicalStock: 1, activeReservedQty: 0, availableStock: 1, variantPriceAgorot: null }],
  };
  const { rerender } = render(wrap(<SellerListingRow listing={base} />));
  expect(screen.getByText(/سلّم القطعة في محل السوق/)).toBeVisible();

  rerender(wrap(<SellerListingRow listing={{ ...base, id: 'l_s', serviceMode: 'self' }} />));
  expect(screen.getByText(/قيد المراجعة/)).toBeVisible();
});

it('M2: opening a route with ?notifRead=ntf_123 marks that notification read and clears the query param', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/auth/me') {
      return Response.json({
        user: {
          id: 'u1', role: 'user', aliasName: 'ليلى', area: 'جنين', phoneVerified: true,
          phoneMasked: '+97059***111', accountVerified: true, isAdultConfirmed: true,
          isApprovedMerchant: false, merchantApplicationStatus: 'none', merchantDecisionNote: null,
          shopName: null, isFlagged: false, needsPassword: false,
        },
      });
    }
    if (url === '/api/notifications/ntf_123/read' && init?.method === 'POST') return Response.json({ ok: true });
    return Response.json({ items: [], cartItems: 0, unreadNotifications: 1, unreadMessages: 0, buyerActionable: 0, admin: null });
  });
  vi.stubGlobal('fetch', fetchMock);

  function LocationProbe() {
    const loc = useLocation();
    return <div data-testid="loc">{loc.pathname}{loc.search}</div>;
  }

  render(wrap(
    <Routes>
      <Route element={<Layout />}>
        <Route path="/orders" element={<LocationProbe />} />
      </Route>
    </Routes>,
    '/orders?orderId=ord_1&notifRead=ntf_123',
  ));

  await vi.waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/notifications/ntf_123/read',
      expect.objectContaining({ method: 'POST' }),
    );
  });
  await vi.waitFor(() => {
    expect(screen.getByTestId('loc')).toHaveTextContent('/orders?orderId=ord_1');
  });
});

it('M4 & M6: shows follow-up /orders links after inspection/offer, SellerOffer confirmation, and ListingsQueue status notice', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/inspections/request') && init?.method === 'POST') return Response.json({ inspection: { id: 'i1', status: 'requested' } });
    if (url.includes('/offers/off_1/respond') && init?.method === 'POST') return Response.json({ offer: { id: 'off_1', status: 'accepted' } });
    if (url.includes('/moderation/listings/l_1/decision') && init?.method === 'POST') return Response.json({ moderationStatus: 'active' });
    return Response.json({ groups: [], items: [] });
  });
  vi.stubGlobal('fetch', fetchMock);

  const item = {
    id: 'lst_1', seller: { id: 's1', displayName: 'سعيد', isVerifiedMerchant: false },
    sellerChannel: 'personal', listingType: 'sale', serviceMode: 'self', category: 'jackets',
    titleAr: 'جاكيت', descriptionAr: 'جيد', brand: null, colorAr: 'أسود', sizeLabel: 'M',
    sizeType: 'letter', condition: 'like_new', noKnownDefects: true, defects: [], defectDetails: null,
    measurements: {}, priceAgorot: 9000, regularPriceAgorot: null, discountPct: null,
    isNegotiable: true, isInspected: false, hasCatalogPhoto: false, area: 'جنين',
    fulfillmentOptions: ['shop_pickup', 'courier_delivery'], photos: [],
    variants: [{ id: 'v1', sizeLabel: 'M', colorAr: 'أسود', physicalStock: 1, availableStock: 1, variantPriceAgorot: null, isInspected: false }],
  } as unknown as ListingItemDto;

  render(wrap(<ListingSecondaryActions item={item} activeVariant={item.variants?.[0]} userId="u1" />));
  fireEvent.click(screen.getByRole('button', { name: /طلب فحص مسبق/ }));
  expect(await screen.findByRole('link', { name: 'طلباتي' })).toHaveAttribute('href', '/orders');
  cleanup();

  const offer = {
    id: 'off_1', listingId: 'lst_1', variantId: 'v1', listingTitle: 'جاكيت', sizeLabel: 'M',
    buyerId: 'b1', sellerId: 's1', offeredPriceAgorot: 8000, counterPriceAgorot: null, agreedPriceAgorot: null,
    maxQuantity: 1, turn: 'seller', status: 'pending', expiresAt: '2027-01-01T00:00:00.000Z',
    acceptedCheckoutExpiresAt: null, createdAt: '2026-12-30T10:00:00.000Z',
  } as OfferDto;
  render(wrap(<SellerOffer offer={offer} />));
  fireEvent.click(screen.getByRole('button', { name: 'قبول' }));
  expect(await screen.findByText(/ننتظر إتمام المشتري/)).toBeVisible();
  cleanup();

  render(wrap(
    <ListingsQueue
      status="pending_review"
      onStatusChange={() => {}}
      items={[{
        id: 'l_1', titleAr: 'قميص', category: 'shirts', sellerChannel: 'personal', listingType: 'sale',
        serviceMode: 'self', priceAgorot: 5000, regularPriceAgorot: null, discountPct: null, area: 'جنين',
        moderationStatus: 'pending_review', archiveReason: null, managedIntakeAt: null, createdAt: '2026-12-30T10:00:00.000Z',
        sellerAlias: 'رامي', shopName: null, isApprovedMerchant: false, thumbUrl: null, photoCount: 1, missingMeasurements: [],
      }]}
    />,
  ));
  fireEvent.click(screen.getByRole('button', { name: 'موافقة' }));
  expect(await screen.findByText('تم اعتماد الإعلان ونشره.')).toBeVisible();
});

it('deep-links /donations?tab=mine&requestId=don_req_1 and highlights donor & requester cards', async () => {
  const scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/auth/me') {
      return Response.json({
        user: {
          id: 'u1', role: 'user', aliasName: 'سارة', area: 'جنين', phoneVerified: true,
          phoneMasked: '+97059***111', accountVerified: true, isAdultConfirmed: true,
          isApprovedMerchant: false, merchantApplicationStatus: 'none', merchantDecisionNote: null,
          shopName: null, isFlagged: false, needsPassword: false,
        },
      });
    }
    if (url.startsWith('/api/donations/listings')) return Response.json({ items: [] });
    if (url === '/api/donations/mine') {
      return Response.json({
        myDonationListings: [{
          id: 'dl_1', category: 'jackets', titleAr: 'معطف للتبرع', sizeLabel: 'M', colorAr: 'أزرق',
          condition: 'good', area: 'جنين', moderationStatus: 'active',
          fulfillmentOptions: ['shop_pickup'], expiresAt: '2027-02-01T00:00:00.000Z',
          createdAt: '2026-12-30T10:00:00.000Z', thumbUrl: null, reservationState: 'open',
          requests: [{
            id: 'don_req_1', listingId: 'dl_1', requesterAlias: 'طالب تبرع', requesterArea: 'جنين',
            status: 'pending', fulfillmentMethod: 'shop_pickup', deliveryFeeAgorot: 0,
            deliveryArea: null, noteAr: null, donorNoteAr: null, handoverNoteAr: null,
            reservedAt: null, completedAt: null, createdAt: '2026-12-30T11:00:00.000Z',
          }],
        }],
        myRequests: [{
          id: 'don_req_2', listingId: 'dl_2', listingTitleAr: 'قميص للتبرع', listingCategory: 'shirts',
          listingSizeLabel: 'L', listingColorAr: 'أبيض', listingArea: 'جنين', listingThumbUrl: null,
          donorAlias: 'متبرع', status: 'selected', fulfillmentMethod: 'shop_pickup',
          itemPriceAgorot: 0, platformCommissionAgorot: 0, deliveryFeeAgorot: 0,
          deliveryArea: null, noteAr: null, donorNoteAr: 'جاهز', handoverNoteAr: null,
          reservedAt: '2026-12-30T11:00:00.000Z', completedAt: null, createdAt: '2026-12-30T10:00:00.000Z',
        }],
      });
    }
    return Response.json({});
  });
  vi.stubGlobal('fetch', fetchMock);

  render(wrap(<DonationsPage />, '/donations?tab=mine&requestId=don_req_1'));
  await vi.waitFor(() => {
    const el = document.getElementById('donation-request-don_req_1');
    expect(el).not.toBeNull();
    expect(el).toHaveClass('ring-2', 'ring-donation');
  });
  expect(scrollIntoView).toHaveBeenCalled();
  cleanup();

  scrollIntoView.mockClear();
  render(wrap(<DonationsPage />, '/donations?requestId=don_req_2'));
  await vi.waitFor(() => {
    const el = document.getElementById('donation-request-don_req_2');
    expect(el).not.toBeNull();
    expect(el).toHaveClass('ring-2', 'ring-donation');
  });
  expect(scrollIntoView).toHaveBeenCalled();
});

it('deep-links /disputes?disputeId=dsp_42 and scrolls the detail panel into view', async () => {
  const scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/auth/me') {
      return Response.json({
        user: {
          id: 'u1', role: 'user', aliasName: 'سارة', area: 'جنين', phoneVerified: true,
          phoneMasked: '+97059***111', accountVerified: true, isAdultConfirmed: true,
          isApprovedMerchant: false, merchantApplicationStatus: 'none', merchantDecisionNote: null,
          shopName: null, isFlagged: false, needsPassword: false,
        },
      });
    }
    if (url.startsWith('/api/disputes/orders')) return Response.json({ items: [] });
    const mockDispute = {
      id: 'dsp_42', orderId: 'ord_42', buyerId: 'u1', sellerId: 'u2',
      buyerAlias: 'سارة', sellerDisplayName: 'رامي', primaryTitleAr: 'جاكيت',
      openedById: 'u1', openedByRole: 'buyer', reason: 'not_as_described', requestedRemedy: 'full_refund',
      detailsAr: 'وصف مختلف', evidence: [], disputedAmountAgorot: 9000, holdId: null, holdActive: false,
      status: 'open_awaiting_response', responseDueAt: '2027-01-02T00:00:00.000Z', isResponseOverdue: false,
      respondedAt: null, decidedRemedy: null, decidedRefundAgorot: null, decisionSummaryAr: null, decidedAt: null,
      refundProcessingStatus: 'not_applicable', appealCount: 0, canAppeal: false, appealedById: null,
      appealReasonAr: null, appealedAt: null, appealDecisionAr: null, appealDecidedAt: null,
      holdReleasedAt: null, responseCount: 0, createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z',
    };
    if (url.startsWith('/api/disputes?')) return Response.json({ items: [mockDispute] });
    if (url === '/api/disputes/dsp_42') {
      return Response.json({
        dispute: mockDispute,
        order: {
          id: 'ord_42', sellerChannel: 'personal', serviceMode: 'self', fulfillmentMethod: 'shop_pickup',
          status: 'delivered_awaiting_confirmation', paymentStatus: 'paid_cash', custodyStatus: 'with_buyer',
          subtotalAgorot: 9000, deliveryFeeAgorot: 0, returnPolicyCode: 'standard_48h', returnWindowHours: 48,
          isDisputed: true, handedOverAt: '2026-12-29T10:00:00.000Z', items: [],
        },
        activeHold: null,
        responses: [],
      });
    }
    return Response.json({});
  });
  vi.stubGlobal('fetch', fetchMock);

  render(wrap(<DisputesPage />, '/disputes?disputeId=dsp_42'));
  await vi.waitFor(() => {
    const panel = document.getElementById('dispute-detail-panel');
    expect(panel).not.toBeNull();
    expect(scrollIntoView).toHaveBeenCalled();
  });
});

it('keeps InspectionsQueue receipt notice visible after the collected item folds into finished disclosure', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/collect-fee') && init?.method === 'POST') {
      return Response.json({ receiptRef: 'RCP-COD-999', feeCollectionStatus: 'collected_cash' });
    }
    return Response.json({});
  });
  vi.stubGlobal('fetch', fetchMock);

  const pending = {
    id: 'ins_1', listingId: 'l1', variantId: 'v1', listingTitle: 'جاكيت', sizeLabel: 'M', colorAr: 'أسود',
    feeAgorot: 500, status: 'declined' as const,
    finding: 'match' as const, reportNotes: null, feePayer: 'requester' as const,
    feeCollectionStatus: 'pending' as const, feeReceiptRef: null, thumbUrl: null,
    createdAt: '2026-12-30T10:00:00.000Z', decisionExpiresAt: null,
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <InspectionsQueue items={[pending]} staffReceipts={false} userId="adm_1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  fireEvent.change(screen.getByLabelText('المبلغ المستلم بالشيكل'), { target: { value: '5.00' } });
  fireEvent.click(screen.getByRole('combobox', { name: 'مستلم النقد' }));
  fireEvent.click(screen.getByRole('option', { name: 'المحل' }));
  fireEvent.click(screen.getByLabelText('أؤكد استلام المبلغ نقداً'));
  fireEvent.click(screen.getByRole('button', { name: 'تسجيل رسوم الفحص' }));
  expect(await screen.findByText('RCP-COD-999')).toBeVisible();

  view.rerender(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <InspectionsQueue
          items={[{ ...pending, feeCollectionStatus: 'collected_cash', feeReceiptRef: 'RCP-COD-999' }]}
          staffReceipts={false}
          userId="adm_1"
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  expect(screen.getByRole('status')).toHaveTextContent('RCP-COD-999');
  expect(screen.getByRole('status')).toBeVisible();
});
