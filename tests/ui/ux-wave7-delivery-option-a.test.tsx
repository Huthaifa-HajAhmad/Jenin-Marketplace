// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { OrderRow, type AdminOrder } from '@web/components/admin/OrderRow';
import {
  computeFulfillmentSupport,
  pickEffectiveMethod,
  visibleFulfillmentMethods,
} from '@web/components/cart/fulfillment-support';
import { InspectionsCard } from '@web/components/cart/InspectionsCard';
import { useFulfillmentSupport } from '@web/components/cart/use-fulfillment-support';
import { SellerOrdersSection } from '@web/components/listings/mine/SellerOrdersSection';
import type { CartSellerGroup, InspectionRecordDto, OrderDto } from '@web/lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

it('hides hub_delivery for single-seller or courier-only carts and offers it for multi-seller shop-eligible carts', () => {
  const allBoth = computeFulfillmentSupport([['shop_pickup', 'courier_delivery']]);
  expect(visibleFulfillmentMethods(1, allBoth)).toEqual(['shop_pickup', 'direct_courier']);
  expect(visibleFulfillmentMethods(2, allBoth)).toEqual(['shop_pickup', 'hub_delivery', 'direct_courier']);

  const courierOnly = computeFulfillmentSupport([['courier_delivery']]);
  expect(courierOnly.hub_delivery.supported).toBe(false);
  expect(visibleFulfillmentMethods(1, courierOnly)).toEqual(['shop_pickup', 'direct_courier']);
  expect(visibleFulfillmentMethods(2, courierOnly)).toEqual(['shop_pickup', 'direct_courier']);
  expect(pickEffectiveMethod('hub_delivery', courierOnly, ['shop_pickup', 'direct_courier'])).toBe('direct_courier');

  const inspectedCourierOnly = computeFulfillmentSupport([['courier_delivery']], null, { hasInspectionHold: true });
  expect(inspectedCourierOnly.hub_delivery.supported).toBe(true);

  // Mixed cart: managed courier-only (seller A) + self pickup+courier (seller B) qualifies for hub_delivery
  const mixedEligible = computeFulfillmentSupport([
    { options: ['courier_delivery'], serviceMode: 'managed' },
    { options: ['shop_pickup', 'courier_delivery'], serviceMode: 'self' },
  ]);
  expect(mixedEligible.hub_delivery.supported).toBe(true);
  expect(visibleFulfillmentMethods(2, mixedEligible)).toEqual(['shop_pickup', 'hub_delivery', 'direct_courier']);

  // Single-seller multi-mode cart (distinctSellerCount === 1) must still hide hub_delivery
  expect(visibleFulfillmentMethods(1, mixedEligible)).toEqual(['shop_pickup', 'direct_courier']);
});

it('never offers hub_delivery in InspectionsCard for a single inspected item', async () => {
  const inspection: InspectionRecordDto = {
    id: 'ins_opt_1', listingId: 'lst_1', variantId: 'var_1', listingTitle: 'معطف شتوي',
    sizeLabel: 'M', colorAr: 'أسود', status: 'report_ready', feeAgorot: 500,
    finding: 'match', reportNotes: null, feePayer: 'requester',
    fulfillmentOptions: ['shop_pickup', 'courier_delivery'],
    decisionExpiresAt: '2027-01-01T12:00:00.000Z', createdAt: '2026-12-30T10:00:00.000Z',
  };
  render(wrap(
    <InspectionsCard
      inspections={[inspection]}
      nowMs={Date.parse('2026-12-30T11:00:00.000Z')}
      userId="u_b"
      onProceed={() => {}}
      onDeclined={() => {}}
    />,
  ));
  fireEvent.click(screen.getByRole('combobox', { name: /طريقة الاستلام أو التوصيل/ }));
  const options = screen.getAllByRole('option').map((el) => el.textContent ?? '');
  expect(options.some((t) => t.includes('استلام مجاني'))).toBe(true);
  expect(options.some((t) => t.includes('توصيل مباشر'))).toBe(true);
  expect(options.some((t) => t.includes('مُجمّع'))).toBe(false);
});

it('supports and shows hub_delivery in useFulfillmentSupport when a courier-only item has an active inspection hold', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/api/listings/lst_a')) {
      return Response.json({ listing: { id: 'lst_a', fulfillmentOptions: ['courier_delivery'] } });
    }
    if (url.endsWith('/api/listings/lst_b')) {
      return Response.json({ listing: { id: 'lst_b', fulfillmentOptions: ['shop_pickup', 'courier_delivery'] } });
    }
    return Response.json({});
  }));

  const groups: CartSellerGroup[] = [
    {
      sellerId: 's_a', sellerDisplayName: 'أحمد', sellerChannel: 'personal', serviceMode: 'self',
      items: [{
        cartItemId: 'ci_a', listingId: 'lst_a', variantId: 'v_a', titleAr: 'جاكيت',
        sizeLabel: 'M', colorAr: 'أسود', quantity: 1, unitPriceAgorot: 9000, availableStock: 1,
        offerId: null, hasInspectionHold: true, thumbUrl: null,
      }],
    },
    {
      sellerId: 's_b', sellerDisplayName: 'ليلى', sellerChannel: 'personal', serviceMode: 'self',
      items: [{
        cartItemId: 'ci_b', listingId: 'lst_b', variantId: 'v_b', titleAr: 'قميص',
        sizeLabel: 'L', colorAr: 'أبيض', quantity: 1, unitPriceAgorot: 6000, availableStock: 1,
        offerId: null, thumbUrl: null,
      }],
    },
  ];

  function Probe() {
    const support = useFulfillmentSupport(groups, true);
    const methods = visibleFulfillmentMethods(2, support);
    return (
      <>
        <div data-testid="pickup-ok">{String(support.shop_pickup.supported)}</div>
        <div data-testid="hub-ok">{String(support.hub_delivery.supported)}</div>
        <div data-testid="methods">{methods.join(',')}</div>
      </>
    );
  }

  render(wrap(<Probe />));
  await vi.waitFor(() => {
    expect(screen.getByTestId('pickup-ok')).toHaveTextContent('false');
  });
  expect(screen.getByTestId('hub-ok')).toHaveTextContent('true');
  expect(screen.getByTestId('methods')).toHaveTextContent('hub_delivery');
});

it('lets a Google-only seller without a phone mark a direct_courier order ready for courier pickup', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/shop')) return Response.json({ shop: null, contact: { phone: null, whatsapp: null } });
    if (url === '/api/seller/orders/ord_dc_1/ready-for-courier' && init?.method === 'POST') {
      return Response.json({ status: 'ready_for_handover', hasPickupPhone: true });
    }
    return Response.json({ items: [] });
  });
  vi.stubGlobal('fetch', fetchMock);

  const orders: OrderDto[] = [
    {
      id: 'ord_dc_1', checkoutGroupId: 'grp_1', sellerId: 'sel_1', sellerChannel: 'personal',
      serviceMode: 'self', fulfillmentMethod: 'direct_courier', status: 'confirmed_preparing',
      custodyStatus: 'with_seller', hasPickupPhone: false,
      subtotalAgorot: 9000, sellerProceedsAgorot: 8550, confirmByAt: '2026-12-31T18:00:00.000Z',
      readyByAt: '2027-01-02T19:30:00.000Z', createdAt: '2026-12-30T18:00:00.000Z',
      items: [{ id: 'oi1', titleArSnapshot: 'جاكيت كتان', sizeLabel: 'L', colorAr: 'أخضر', quantity: 1, unitPriceAgorot: 9000, lineTotalAgorot: 9000 }],
    },
    {
      id: 'ord_dc_ready', checkoutGroupId: 'grp_2', sellerId: 'sel_1', sellerChannel: 'personal',
      serviceMode: 'self', fulfillmentMethod: 'direct_courier', status: 'ready_for_handover',
      custodyStatus: 'with_seller', hasPickupPhone: true,
      subtotalAgorot: 7000, sellerProceedsAgorot: 6650, confirmByAt: '2026-12-31T18:00:00.000Z',
      readyByAt: '2027-01-02T19:30:00.000Z', createdAt: '2026-12-30T18:00:00.000Z',
      items: [{ id: 'oi2', titleArSnapshot: 'قميص قطن', sizeLabel: 'M', colorAr: 'أبيض', quantity: 1, unitPriceAgorot: 7000, lineTotalAgorot: 7000 }],
    },
  ];

  render(wrap(<SellerOrdersSection orders={orders} sellerHasPhone={false} />));
  const phoneInput = screen.getByLabelText(/رقم هاتفك لتنسيق استلام المندوب/);
  fireEvent.change(phoneInput, { target: { value: '0598765432' } });
  fireEvent.click(screen.getByRole('button', { name: 'القطعة جاهزة لاستلام المندوب' }));
  await vi.waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/seller/orders/ord_dc_1/ready-for-courier',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ pickupPhone: '0598765432' }) }),
    );
  });

  expect(screen.getByText(/بانتظار استلام مندوب التوصيل/)).toBeVisible();
  expect(screen.queryByText(/وصلت القطعة للمحل وبانتظار تسليمها/)).not.toBeInTheDocument();
});

it('shows seller pickup town/phone and courier dispatch action on admin OrderRow', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === '/api/admin/orders/ord_adm_dc/dispatch-courier' && init?.method === 'POST') {
      return Response.json({ custodyStatus: 'dispatched_courier' });
    }
    return Response.json({});
  });
  vi.stubGlobal('fetch', fetchMock);

  const order: AdminOrder = {
    id: 'ord_adm_dc', checkoutGroupId: 'grp_1', buyerId: 'buy_1', sellerId: 'sel_1',
    sellerChannel: 'personal', serviceMode: 'self', fulfillmentMethod: 'direct_courier',
    status: 'ready_for_handover', custodyStatus: 'with_seller', paymentStatus: 'outstanding',
    subtotalAgorot: 8000, quotedDeliveryFeeAgorot: 2000, deliveryFeeAgorot: 0,
    isDisputed: false, disputeReason: null, buyerAlias: 'سلمى', sellerDisplayName: 'راما',
    sellerArea: 'قباطية', sellerPhone: '+970598765432',
    delivery: { town: 'رام الله', landmark: 'شارع الإرسال', phone: '+970599100002' },
    collectionExpiresAt: null, confirmByAt: '2026-12-31T18:00:00.000Z',
    readyByAt: '2027-01-02T19:30:00.000Z', createdAt: '2026-12-30T18:00:00.000Z',
    items: [{ id: 'oi1', titleArSnapshot: 'جاكيت صوف', sizeLabel: 'M', colorAr: 'رمادي', quantity: 1, unitPriceAgorot: 8000, lineTotalAgorot: 8000 }],
  };

  render(wrap(<ul><OrderRow order={order} staffReceipts={false} onRecorded={() => {}} /></ul>));
  expect(screen.getByText(/قباطية/)).toBeVisible();
  expect(screen.getByRole('link', { name: '+970598765432' })).toHaveAttribute('href', 'tel:+970598765432');
  expect(screen.getByText(/التوصيل إلى:/)).toBeVisible();

  expect(screen.getByText(/المطلوب تحصيله/)).toHaveTextContent('₪100');
  expect(screen.getByText(/رسوم التوصيل/)).toHaveTextContent('₪20');
  fireEvent.click(screen.getByRole('button', { name: 'تسليم للمندوب' }));
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'تأكيد استلام المندوب' }));
  await vi.waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/orders/ord_adm_dc/dispatch-courier',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
