// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';
import { clearCheckoutHold, registerCheckoutHold } from '../../src/web/lib/checkout-hold';

const BUYER = {
  id: 'usr_b1',
  aliasName: 'سلمى',
  area: 'جنين',
  role: 'user' as const,
  phoneMasked: '+9705***111',
  phoneVerified: true,
  isAdultConfirmed: true,
  isApprovedMerchant: false,
  merchantApplicationStatus: 'none' as const,
  shopName: null,
  isFlagged: false,
};

afterEach(() => {
  cleanup();
  clearCheckoutHold();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

function renderRoute(path: string, mockFetch: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => mockFetch(String(input), init)));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('shows the realigned 5-tab mobile dock and guest Help + member Cart/Notifications header links', async () => {
  const { unmount } = renderRoute('/', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
    return Response.json({ items: [], total: 0 });
  });
  const dock = await screen.findByRole('navigation', { name: 'التنقل السفلي' });
  expect([...dock.querySelectorAll('a')].map((a) => a.textContent?.trim())).toEqual([
    'تصفح', 'طلباتي', 'أضف', 'الرسائل', 'حسابي',
  ]);
  expect(await screen.findByRole('link', { name: 'المساعدة' })).toHaveAttribute('href', '/help');
  unmount();

  renderRoute('/', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER });
    if (url.startsWith('/api/nav-counts')) return Response.json({ unreadNotifications: 2, cartItems: 1, unreadMessages: 0, buyerActionable: 3, admin: null });
    return Response.json({ items: [], total: 0 });
  });
  expect(await screen.findByRole('link', { name: /^السلة$/ })).toHaveAttribute('href', '/cart');
  expect(screen.getByRole('link', { name: /^الإشعارات$/ })).toHaveAttribute('href', '/notifications');
});

it('shows error + retry banner on /orders instead of silently pretending orders are empty', async () => {
  renderRoute('/orders', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER });
    if (url.startsWith('/api/orders/buyer')) return Response.json({ error: 'تعذّر جلب الطلبات.' }, { status: 500 });
    return Response.json({ items: [], groups: [] });
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('تعذّر جلب الطلبات.');
  expect(screen.getByRole('button', { name: 'إعادة المحاولة' })).toBeVisible();
});

it('hides competing FulfillmentChooser while a checkout hold is active and lets buyer cancel hold with warning tone', async () => {
  registerCheckoutHold({
    checkoutSessionId: 'chk_1',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    fulfillmentMethod: 'shop_pickup',
  });
  let cancelled = false;
  renderRoute('/cart', (url, init) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER, pilotPayments: 'cash_only' });
    if (url === '/api/checkout/chk_1/cancel' && init?.method === 'POST') {
      cancelled = true;
      return Response.json({ ok: true, status: 'cancelled', restoredInspectionIds: [] });
    }
    if (url.startsWith('/api/cart')) {
      return Response.json({
        groups: [{
          sellerId: 'sel_1', sellerDisplayName: 'سارة', sellerChannel: 'personal', serviceMode: 'self',
          items: [{
            cartItemId: 'c1', listingId: 'l1', variantId: 'v1', titleAr: 'معطف', sizeLabel: 'M', colorAr: 'أسود',
            quantity: 1, unitPriceAgorot: 9000, availableStock: 0, offerId: null, thumbUrl: null,
          }],
        }],
      });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByRole('heading', { name: 'القطع محجوزة لإتمام الطلب' })).toBeVisible();
  expect(screen.getByText(/الدفع نقداً عند الاستلام/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /حجز القطع لمدة/ })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'تعديل طريقة الاستلام / إلغاء الحجز' }));
  await waitFor(() => expect(cancelled).toBe(true));
  expect(await screen.findByRole('button', { name: /حجز القطع لمدة/ })).toBeVisible();
});

it('shows dispute and review links on buyer orders and counter-offer + deadline on offers inside /orders', async () => {
  const handedOverAt = new Date(Date.now() - 2 * 3_600_000).toISOString();
  const futureIso = new Date(Date.now() + 6 * 3_600_000).toISOString();
  renderRoute('/orders', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER });
    if (url.startsWith('/api/orders/buyer')) {
      return Response.json({
        items: [{
          id: 'ord_done_1', checkoutGroupId: 'grp_1', sellerId: 'sel_1', sellerChannel: 'personal',
          serviceMode: 'self', fulfillmentMethod: 'shop_pickup', status: 'completed', paymentStatus: 'collected',
          custodyStatus: 'handed_over', subtotalAgorot: 10000, quotedDeliveryFeeAgorot: 0, returnWindowHours: 24,
          isDisputed: false, handedOverAt, confirmByAt: futureIso, readyByAt: futureIso, createdAt: handedOverAt,
          items: [{ id: 'oi1', listingId: 'lst_1', titleArSnapshot: 'سترة صوف', sizeLabel: 'L', colorAr: 'رمادي', quantity: 1, unitPriceAgorot: 10000, lineTotalAgorot: 10000 }],
        }],
      });
    }
    if (url.startsWith('/api/offers/mine')) {
      return Response.json({
        items: [{
          id: 'off_1', listingId: 'lst_2', listingTitle: 'فستان', variantId: 'v2', sizeLabel: 'M',
          buyerId: BUYER.id, sellerId: 'sel_2', offeredPriceAgorot: 7000, counterPriceAgorot: 9000,
          agreedPriceAgorot: null, turn: 'buyer', status: 'countered', expiresAt: futureIso, acceptedCheckoutExpiresAt: null,
        }],
      });
    }
    return Response.json({ items: [], groups: [] });
  });
  expect(await screen.findByRole('link', { name: 'فتح شكوى / إرجاع' })).toHaveAttribute('href', '/disputes?orderId=ord_done_1');
  expect(screen.getByRole('link', { name: 'تقييم التجربة' })).toHaveAttribute('href', '/reviews?orderId=ord_done_1');
  expect(screen.getByRole('button', { name: 'اقتراح سعر آخر' })).toBeVisible();
});

it('shows multi-size VariantPicker to guests on /items/:id', async () => {
  renderRoute('/items/lst_multi', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
    if (url.startsWith('/api/listings/lst_multi')) {
      return Response.json({
        listing: {
          id: 'lst_multi', listingType: 'sale', sellerChannel: 'merchant', serviceMode: 'self',
          titleAr: 'قميص كتان', descriptionAr: 'قميص جديد', category: 'shirts', condition: 'new_with_tags',
          sizeLabel: 'M', colorAr: 'أبيض', priceAgorot: 8000, regularPriceAgorot: 12000, discountPct: 33,
          area: 'جنين', isInspected: false, isNegotiable: false, noKnownDefects: true, defects: [],
          measurements: {}, fulfillmentOptions: ['shop_pickup'], photos: [], hasCatalogPhoto: false,
          seller: { id: 'sel_m', displayName: 'بوتيك', isVerifiedMerchant: true, area: 'جنين', completedSalesCount: 5 },
          variants: [
            { id: 'v1', sizeLabel: 'M', colorAr: 'أبيض', availableStock: 2, variantPriceAgorot: 8000, isInspected: false, isInspectionReserved: false },
            { id: 'v2', sizeLabel: 'L', colorAr: 'أزرق', availableStock: 1, variantPriceAgorot: 9000, isInspected: false, isInspectionReserved: false },
          ],
        },
      });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByRole('button', { name: /M · أبيض/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /L · أزرق/ })).toBeVisible();
});
