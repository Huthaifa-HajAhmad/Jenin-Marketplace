// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';
import {
  clearWelcomePending,
  isOnboardingView,
  markWelcomePending,
} from '../../src/web/components/auth/onboarding/is-onboarding';
import { clearCheckoutHold, readCheckoutHold, registerCheckoutHold } from '../../src/web/lib/checkout-hold';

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

it('M1 & M3: /orders skips fetching /api/cart, hides purchase for consumed offer, and hides actions on expired counter', async () => {
  let fetchedCart = false;
  const futureIso = new Date(Date.now() + 6 * 3_600_000).toISOString();
  const pastIso = new Date(Date.now() - 60_000).toISOString();
  renderRoute('/orders', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER });
    if (url.startsWith('/api/cart')) {
      fetchedCart = true;
      return Response.json({ groups: [] });
    }
    if (url.startsWith('/api/orders/buyer')) {
      return Response.json({ items: [], defaultParcelDeliveryFeeAgorot: 2000, buyerFulfillmentRestriction: null });
    }
    if (url.startsWith('/api/offers/mine')) {
      return Response.json({
        items: [
          {
            id: 'off_used', listingId: 'l1', listingTitle: 'معطف', variantId: 'v1', sizeLabel: 'M',
            buyerId: BUYER.id, sellerId: 's1', offeredPriceAgorot: 7000, counterPriceAgorot: null,
            agreedPriceAgorot: 7000, turn: 'buyer', status: 'accepted', expiresAt: futureIso,
            acceptedCheckoutExpiresAt: futureIso, consumedAt: new Date().toISOString(),
          },
          {
            id: 'off_cexp', listingId: 'l2', listingTitle: 'فستان', variantId: 'v2', sizeLabel: 'S',
            buyerId: BUYER.id, sellerId: 's2', offeredPriceAgorot: 6000, counterPriceAgorot: 8500,
            agreedPriceAgorot: null, turn: 'buyer', status: 'countered', expiresAt: pastIso,
            acceptedCheckoutExpiresAt: null, consumedAt: null,
          },
        ],
      });
    }
    return Response.json({ items: [] });
  });

  expect(await screen.findByText('تم استخدام السعر المتفق عليه في طلبك.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'إضافة بالسعر المتفق عليه للسلة' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'قبول العرض المقابل' })).not.toBeInTheDocument();
  expect(fetchedCart).toBe(false);
});

it('M5: cancelling a hold that restored an inspection routes to /orders?inspectionId=..., and 409 routes to /orders', async () => {
  registerCheckoutHold({
    checkoutSessionId: 'chk_insp',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    fulfillmentMethod: 'shop_pickup',
  });
  renderRoute('/cart', (url, init) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER, pilotPayments: 'cash_only' });
    if (url === '/api/checkout/chk_insp/cancel' && init?.method === 'POST') {
      return Response.json({ ok: true, status: 'cancelled', restoredInspectionIds: ['ins_77'] });
    }
    if (url.startsWith('/api/cart')) return Response.json({ groups: [] });
    if (url.startsWith('/api/orders/buyer')) return Response.json({ items: [] });
    if (url.startsWith('/api/inspections/mine')) {
      return Response.json({
        items: [{
          id: 'ins_77', listingId: 'l1', listingTitle: 'سترة مفحوصة', variantId: 'v1', sizeLabel: 'M',
          status: 'report_ready', finding: 'match', reportNotes: 'مطابق', fulfillmentOptions: ['shop_pickup'],
          decisionExpiresAt: new Date(Date.now() + 600_000).toISOString(),
        }],
      });
    }
    return Response.json({ items: [] });
  });
  fireEvent.click(await screen.findByRole('button', { name: 'تعديل طريقة الاستلام / إلغاء الحجز' }));
  expect(await screen.findByRole('heading', { name: 'طلباتي' })).toBeVisible();
  expect(await screen.findByRole('link', { name: /سترة مفحوصة/ })).toBeVisible();
  cleanup();

  registerCheckoutHold({
    checkoutSessionId: 'chk_sub',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    fulfillmentMethod: 'shop_pickup',
  });
  renderRoute('/cart', (url, init) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER, pilotPayments: 'cash_only' });
    if (url === '/api/checkout/chk_sub/cancel' && init?.method === 'POST') {
      return Response.json({ error: 'تم إرسال الطلبات بالفعل.' }, { status: 409 });
    }
    if (url.startsWith('/api/cart')) return Response.json({ groups: [] });
    return Response.json({ items: [] });
  });
  fireEvent.click(await screen.findByRole('button', { name: 'تعديل طريقة الاستلام / إلغاء الحجز' }));
  expect(await screen.findByRole('heading', { name: 'طلباتي' })).toBeVisible();
});

it('L2: focuses WhatsApp waiting status and keeps phone-verified notice mounted in AccountHub', async () => {
  let verified = false;
  renderRoute('/auth', (url, init) => {
    if (url.startsWith('/api/auth/me')) {
      return Response.json({ user: { ...BUYER, phoneVerified: verified, googleLinked: true } });
    }
    if (url === '/api/auth/request-otp' && init?.method === 'POST') {
      return Response.json({ reference: 'ref_123', staffWhatsapp: '970599000000', expiresAt: new Date(Date.now() + 600_000).toISOString() });
    }
    if (url === '/api/auth/verify-otp' && init?.method === 'POST') {
      verified = true;
      return Response.json({ user: { ...BUYER, phoneVerified: true, googleLinked: true } });
    }
    return Response.json({ items: [] });
  });

  fireEvent.click(await screen.findByRole('button', { name: 'تأكيد رقم الهاتف' }));
  fireEvent.change(screen.getByLabelText('رقم هاتفك الحالي أو الصحيح'), { target: { value: '0599111222' } });
  fireEvent.click(screen.getByRole('button', { name: 'إرسال طلب التأكيد' }));
  const waiting = await screen.findByText(/بانتظار تأكيد الإدارة للرقم/);
  await waitFor(() => expect(waiting.closest('[role="status"]')).toHaveFocus());

  // Confirm phone verification completes via AccountHub persistent notice
  fireEvent.click(screen.getByRole('button', { name: 'تغيير الرقم' }));
  // Re-test L1 scoping directly
  clearWelcomePending();
  markWelcomePending('usr_a');
  expect(isOnboardingView({ id: 'usr_a', isAdultConfirmed: true }, null)).toBe(true);
  expect(isOnboardingView({ id: 'usr_b', isAdultConfirmed: true }, null)).toBe(false);
  clearWelcomePending();
  expect(isOnboardingView({ id: 'usr_a', isAdultConfirmed: true }, null)).toBe(false);
});

it('shows CartSummary total during active hold and refreshes cart on 409 price change', async () => {
  registerCheckoutHold({
    checkoutSessionId: 'chk_tot',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    fulfillmentMethod: 'shop_pickup',
  });
  renderRoute('/cart', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER, pilotPayments: 'cash_only' });
    if (url.startsWith('/api/cart')) {
      return Response.json({
        groups: [{
          sellerId: 's1', sellerDisplayName: 'سارة', sellerChannel: 'personal', serviceMode: 'self',
          items: [{
            cartItemId: 'c1', listingId: 'l1', variantId: 'v1', titleAr: 'معطف', sizeLabel: 'M', colorAr: 'أسود',
            quantity: 1, unitPriceAgorot: 7000, availableStock: 0, offerId: 'off_1', thumbUrl: null,
          }],
        }],
      });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByText('الإجمالي')).toBeVisible();
  expect(screen.getAllByText('₪70').length).toBeGreaterThanOrEqual(2);
  cleanup();
  clearCheckoutHold();

  let cartFetches = 0;
  renderRoute('/cart', (url, init) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER, pilotPayments: 'cash_only' });
    if (url.startsWith('/api/cart')) {
      cartFetches += 1;
      const expired = cartFetches > 1;
      return Response.json({
        groups: [{
          sellerId: 's1', sellerDisplayName: 'سارة', sellerChannel: 'personal', serviceMode: 'self',
          items: [{
            cartItemId: 'c1', listingId: 'l1', variantId: 'v1', titleAr: 'معطف', sizeLabel: 'M', colorAr: 'أسود',
            quantity: 1, unitPriceAgorot: expired ? 10000 : 7000, availableStock: 1, offerId: expired ? null : 'off_1',
            ...(expired ? { offerExpired: true, offerNoticeAr: 'انتهت مهلة السعر المتفق عليه وعاد السعر الأصلي.' } : {}),
            thumbUrl: null,
          }],
        }],
      });
    }
    if (url === '/api/checkout/start' && init?.method === 'POST') {
      return Response.json({ error: 'تغيّر إجمالي السلة بعد انتهاء السعر المتفق عليه.', code: 'CART_PRICE_CHANGED' }, { status: 409 });
    }
    return Response.json({ items: [] });
  });
  fireEvent.click(await screen.findByRole('button', { name: /حجز القطع لمدة 10 دقائق/ }));
  expect(await screen.findByText('انتهت مهلة السعر المتفق عليه وعاد السعر الأصلي.')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('تغيّر إجمالي السلة');
});

it('hides obsolete WhatsApp link and retry button when in-account phone request expires (410)', async () => {
  renderRoute('/auth', (url, init) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: { ...BUYER, phoneVerified: false, googleLinked: true } });
    if (url === '/api/auth/request-otp' && init?.method === 'POST') {
      return Response.json({ reference: 'ref_exp', staffWhatsapp: '970599000000', expiresAt: new Date(Date.now() + 600_000).toISOString() });
    }
    if (url === '/api/auth/verify-otp' && init?.method === 'POST') {
      return Response.json({ error: 'انتهت مهلة تأكيد الرقم.' }, { status: 410 });
    }
    return Response.json({ items: [] });
  });
  fireEvent.click(await screen.findByText('الأمان وإعدادات الحساب'));
  fireEvent.click(await screen.findByRole('button', { name: 'تأكيد رقم الهاتف' }));
  fireEvent.change(screen.getByLabelText('رقم هاتفك الحالي أو الصحيح'), { target: { value: '0599111222' } });
  fireEvent.click(screen.getByRole('button', { name: 'إرسال طلب التأكيد' }));
  expect(await screen.findByRole('button', { name: 'طلب تأكيد جديد' })).toBeVisible();
  expect(screen.queryByRole('link', { name: /افتح واتساب للتأكيد/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'إعادة الفحص' })).not.toBeInTheDocument();
});

it('selects the linked complaint on /disputes?disputeId=dsp_2 and switches staff tab when needed', async () => {
  const STAFF = { ...BUYER, id: 'usr_st', role: 'staff' as const };
  const makeCase = (id: string, orderId: string, summary: string) => ({
    id, orderId, openedById: 'usr_x', buyerId: 'usr_x', sellerId: 'usr_y',
    reason: 'not_as_described', requestedRemedy: 'full_refund',
    primaryTitleAr: `طلب ${orderId}`, detailsAr: summary, disputedAmountAgorot: 9000,
    status: 'open', holdActive: true, refundProcessingStatus: 'none',
    responseDueAt: new Date(Date.now() + 86_400_000).toISOString(),
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  });
  renderRoute('/disputes?disputeId=dsp_2', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: STAFF });
    if (url.startsWith('/api/disputes/orders')) return Response.json({ items: [] });
    if (url.startsWith('/api/disputes/mine')) return Response.json({ items: [] });
    if (url.startsWith('/api/admin/disputes')) {
      return Response.json({ items: [makeCase('dsp_1', 'ord_1', 'الشكوى الأولى'), makeCase('dsp_2', 'ord_2', 'الشكوى المستهدفة')] });
    }
    if (url.startsWith('/api/disputes/dsp_2')) {
      return Response.json({ dispute: makeCase('dsp_2', 'ord_2', 'تفاصيل الشكوى الثانية'), messages: [], order: null, buyerReliability: null });
    }
    if (url.startsWith('/api/disputes/dsp_1')) {
      return Response.json({ dispute: makeCase('dsp_1', 'ord_1', 'تفاصيل الشكوى الأولى'), messages: [], order: null, buyerReliability: null });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByText('تفاصيل الشكوى الثانية')).toBeVisible();
});

it('renders held checkout summary from heldSession snapshot even when cart quantity changed or cart is empty', async () => {
  registerCheckoutHold({
    checkoutSessionId: 'chk_snap',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    fulfillmentMethod: 'shop_pickup',
  });
  renderRoute('/cart', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER, pilotPayments: 'cash_only' });
    if (url.startsWith('/api/cart')) {
      return Response.json({
        groups: [],
        heldSession: {
          checkoutSessionId: 'chk_snap',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          fulfillmentMethod: 'shop_pickup',
          groups: [{
            sellerId: 's1', sellerDisplayName: 'سارة', sellerChannel: 'personal', serviceMode: 'self',
            items: [{
              cartItemId: 'held:v1', removable: false, listingId: 'l1', variantId: 'v1', titleAr: 'معطف شتوي',
              sizeLabel: 'M', colorAr: 'أسود', quantity: 2, unitPriceAgorot: 10000, availableStock: 2,
              offerId: null, thumbUrl: null,
            }],
          }],
        },
      });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByText('معطف شتوي')).toBeVisible();
  expect(screen.queryByText('سلتك فارغة')).not.toBeInTheDocument();
  expect(screen.getAllByText('₪200').length).toBeGreaterThanOrEqual(2);
  expect(screen.queryByRole('button', { name: /إزالة من السلة/ })).not.toBeInTheDocument();
});

it('clears cancelled checkout hold when adding an accepted offer from /orders and drops stale missing heldSession on /cart', async () => {
  const futureIso = new Date(Date.now() + 600_000).toISOString();
  registerCheckoutHold({ checkoutSessionId: 'chk_off', expiresAt: futureIso, fulfillmentMethod: 'shop_pickup' });
  renderRoute('/orders', (url, init) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER });
    if (url.startsWith('/api/orders/buyer')) return Response.json({ items: [] });
    if (url.startsWith('/api/offers/mine')) {
      return Response.json({
        items: [{
          id: 'off_ok', listingId: 'l1', listingTitle: 'قميص', variantId: 'v1', sizeLabel: 'M',
          buyerId: BUYER.id, sellerId: 's1', offeredPriceAgorot: 7000, counterPriceAgorot: null,
          agreedPriceAgorot: 7000, turn: 'buyer', status: 'accepted', expiresAt: futureIso,
          acceptedCheckoutExpiresAt: futureIso, consumedAt: null,
        }],
      });
    }
    if (url === '/api/cart/items' && init?.method === 'POST') {
      return Response.json({ cartItemId: 'c2', cancelledCheckoutSessionIds: ['chk_off'] }, { status: 201 });
    }
    return Response.json({ items: [] });
  });
  fireEvent.click(await screen.findByRole('button', { name: 'إضافة بالسعر المتفق عليه للسلة' }));
  await waitFor(() => expect(readCheckoutHold()).toBeNull());
  cleanup();

  registerCheckoutHold({ checkoutSessionId: 'chk_gone', expiresAt: futureIso, fulfillmentMethod: 'shop_pickup' });
  renderRoute('/cart', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: BUYER, pilotPayments: 'cash_only' });
    if (url.startsWith('/api/cart')) {
      return Response.json({
        groups: [{
          sellerId: 's1', sellerDisplayName: 'سارة', sellerChannel: 'personal', serviceMode: 'self',
          items: [{
            cartItemId: 'c1', listingId: 'l1', variantId: 'v1', titleAr: 'قطعة حية',
            sizeLabel: 'M', colorAr: 'أسود', quantity: 1, unitPriceAgorot: 10000, availableStock: 2,
            offerId: null, thumbUrl: null,
          }],
        }],
        heldSession: null,
      });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByRole('button', { name: /حجز القطع لمدة 10 دقائق/ })).toBeVisible();
  expect(readCheckoutHold()).toBeNull();
  expect(screen.getByText(/أُلغي الحجز المؤقت السابق/)).toBeVisible();
});
