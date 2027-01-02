// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';
import { pickSelectOption } from './select-helper';

const MEMBER = {
  id: 'usr_m1', aliasName: 'سلمى', area: 'جنين', role: 'user' as const,
  phoneMasked: '+9705***111', phoneVerified: true, isAdultConfirmed: true,
  isApprovedMerchant: false, merchantApplicationStatus: 'none' as const, shopName: null, isFlagged: false,
};

afterEach(() => { cleanup(); window.sessionStorage.clear(); vi.unstubAllGlobals(); });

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

it('managed listing intake on /sell skips required photos/cm and shows drop-off ShopInfo after submit', async () => {
  renderRoute('/sell', (url, init) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: MEMBER });
    if (url.startsWith('/api/shop')) {
      return Response.json({ shop: { name: 'سوق جنين', address: 'شارع الناصرة، جنين', hours: '10-18' }, contact: {} });
    }
    if (url === '/api/seller/listings' && init?.method === 'POST') {
      return Response.json({ listing: { id: 'lst_mg1' }, moderationStatus: 'pending_review', pricingSummary: {} }, { status: 201 });
    }
    return Response.json({ items: [] });
  });
  fireEvent.click(await screen.findByRole('button', { name: /خلّيها علينا/ }));
  expect(screen.getByText(/اختياري مع «خلّيها علينا»/)).toBeVisible();
  expect(screen.getByRole('link', { name: /قدّم طلب توثيق محل/ })).toHaveAttribute('href', '/my-listings?applyMerchant=1');

  pickSelectOption(screen.getByLabelText('التصنيف'), 'jackets');
  pickSelectOption(screen.getByLabelText(/الحالة/), 'like_new');
  fireEvent.change(screen.getByLabelText(/عنوان القطعة/), { target: { value: 'معطف شتوي' } });
  fireEvent.change(screen.getByLabelText(/الوصف/), { target: { value: 'معطف نظيف جدا' } });
  fireEvent.change(screen.getByLabelText(/اللون/), { target: { value: 'أسود' } });
  fireEvent.change(screen.getByLabelText(/^المقاس/), { target: { value: 'M' } });
  fireEvent.click(screen.getByRole('button', { name: 'لا توجد عيوب' }));
  fireEvent.change(screen.getByLabelText(/سعر البيع بالشيكل/), { target: { value: '90' } });
  fireEvent.click(screen.getByRole('button', { name: 'نشر القطعة' }));

  expect(await screen.findByText(/شارع الناصرة، جنين/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'متابعة إعلاناتي' })).toHaveAttribute('href', '/my-listings?listingId=lst_mg1');
});

it('shows merchant rejection note, inspection edit warning, seller order details, and retry banners on /my-listings', async () => {
  const futureIso = new Date(Date.now() + 86_400_000).toISOString();
  renderRoute('/my-listings?applyMerchant=1&orderId=ord_s1', (url) => {
    if (url.startsWith('/api/auth/me')) {
      return Response.json({ user: { ...MEMBER, merchantApplicationStatus: 'rejected', shopName: 'بوتيك', merchantDecisionNote: 'أرفق صورة الواجهة' } });
    }
    if (url.startsWith('/api/shop')) return Response.json({ shop: { name: 'سوق جنين', address: 'وسط البلد' }, contact: {} });
    if (url.startsWith('/api/seller/listings')) {
      return Response.json({
        items: [{
          id: 'l_don', listingType: 'donation', sellerChannel: 'personal', serviceMode: 'self',
          titleAr: 'فستان تبرع', category: 'dresses', area: 'جنين', sizeLabel: 'M', colorAr: 'أزرق',
          priceAgorot: 0, expectedProceedsAgorot: 0, moderationStatus: 'archived', archiveReason: 'seller_manual',
          isInspected: false, variants: [{ id: 'v1', sizeLabel: 'M', colorAr: 'أزرق', physicalStock: 0, availableStock: 0 }],
        }, {
          id: 'l_ins', listingType: 'sale', sellerChannel: 'personal', serviceMode: 'self',
          titleAr: 'سترة مفحوصة', category: 'jackets', area: 'جنين', sizeLabel: 'L', colorAr: 'رمادي',
          priceAgorot: 9000, expectedProceedsAgorot: 8550, moderationStatus: 'active', isInspected: true,
          variants: [{ id: 'v2', sizeLabel: 'L', colorAr: 'رمادي', physicalStock: 1, availableStock: 1 }],
        }],
      });
    }
    if (url.startsWith('/api/listings/l_ins')) {
      return Response.json({ listing: { id: 'l_ins', descriptionAr: 'وصف مفحوص', condition: 'like_new', noKnownDefects: true, defects: [], measurements: {} } });
    }
    if (url.startsWith('/api/orders/seller')) {
      return Response.json({
        items: [{
          id: 'ord_s1', checkoutGroupId: 'g1', sellerId: MEMBER.id, sellerChannel: 'personal',
          serviceMode: 'self', fulfillmentMethod: 'shop_pickup', status: 'confirmed_preparing',
          subtotalAgorot: 9000, sellerProceedsAgorot: 8550, confirmByAt: futureIso, readyByAt: futureIso, createdAt: futureIso,
          items: [{ id: 'oi1', listingId: 'l_ins', titleArSnapshot: 'سترة مفحوصة', sizeLabel: 'L', colorAr: 'رمادي', quantity: 1, unitPriceAgorot: 9000, lineTotalAgorot: 9000 }],
        }],
      });
    }
    if (url.startsWith('/api/seller/inspections')) return Response.json({ error: 'فشل جلب الفحوصات' }, { status: 500 });
    return Response.json({ items: [] });
  });
  expect(await screen.findByText(/أرفق صورة الواجهة/)).toBeVisible();
  fireEvent.click(await screen.findByText(/قطع مباعة أو مؤرشفة/));
  expect(await screen.findByText('تم التبرع بها')).toBeVisible();
  expect(await screen.findByText('وسط البلد')).toBeVisible();
  expect(await screen.findByRole('button', { name: 'إعادة المحاولة' })).toBeVisible();
  fireEvent.click(screen.getAllByRole('button', { name: 'تعديل' })[0]!);
  const titleInput = await screen.findByLabelText('العنوان');
  fireEvent.change(titleInput, { target: { value: 'سترة مفحوصة معدّلة' } });
  expect(await screen.findByText(/سيُلغى شعار الفحص/)).toBeVisible();
});

it('renders dispute evidence and requires explicit review ratings instead of 5/5 defaults', async () => {
  renderRoute('/disputes?disputeId=d1', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: MEMBER });
    if (url.startsWith('/api/disputes/d1')) {
      return Response.json({
        dispute: {
          id: 'd1', orderId: 'o1', buyerId: MEMBER.id, sellerId: 's1', openedById: MEMBER.id, openedByRole: 'buyer',
          reason: 'not_as_described', requestedRemedy: 'full_refund', detailsAr: 'بقعة واضحة بالكم',
          evidence: [{ kind: 'text_note', labelAr: 'ملاحظة القياس', value: 'العرض 46 بدل 52' }],
          disputedAmountAgorot: 9000, holdActive: true, status: 'open_awaiting_response',
          responseDueAt: new Date(Date.now() + 86_400_000).toISOString(), refundProcessingStatus: 'none',
          appealCount: 0, canAppeal: false, responseCount: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        },
        messages: [], order: null, buyerReliability: null,
      });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByText(/العرض 46 بدل 52/)).toBeVisible();
  cleanup();

  renderRoute('/reviews', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: MEMBER });
    if (url.startsWith('/api/reviews/mine')) {
      return Response.json({
        isStaff: false,
        orders: [{
          orderId: 'o_rev', roleInOrder: 'buyer', buyerId: MEMBER.id, buyerAlias: 'سلمى',
          sellerId: 's1', sellerDisplayName: 'بوتيك', sellerChannel: 'personal', subtotalAgorot: 9000,
          paymentStatus: 'collected', handedOverAt: new Date().toISOString(),
          windowExpiresAt: new Date(Date.now() + 86_400_000).toISOString(), windowOpen: true,
          canSubmitReview: true, myReview: null, publicSellerReview: null, itemsSummaryAr: 'معطف',
          revealState: { isRevealed: false, revealReason: 'hidden', revealedAtIso: null, windowExpiresAtIso: new Date().toISOString() },
        }],
      });
    }
    if (url.startsWith('/api/sellers/')) {
      return Response.json({
        seller: { id: 's1', displayName: 'بوتيك', area: 'جنين', isVerifiedMerchant: false, completedSalesCount: 1 },
        summary: { reviewCount: 0, averageOverall: 0, averageAccuracy: 0, averageCondition: 0, averageCommunication: 0, averagePreparation: 0 },
        reviews: [],
      });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByRole('button', { name: 'إرسال التقييم' })).toBeDisabled();
});

it('Stage 2 review UI fixes: aligns Help/Terms inspection fee copy, blocks unsafe evidence links, renders reply evidence, and guards deep-link scroll', async () => {
  // H1: Help & Terms must NOT promise free inspection on purchase
  renderRoute('/help', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
    if (url.startsWith('/api/shop')) return Response.json({ shop: null, contact: {} });
    return Response.json({ items: [] });
  });
  fireEvent.click(await screen.findByText('كيف يعمل الفحص داخل المحل؟'));
  expect(await screen.findByText(/حتى لو تراجع عن الشراء/)).toBeVisible();
  expect(screen.queryByText(/مجانية عند إتمام الشراء/)).toBeNull();
  cleanup();

  renderRoute('/terms', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
    return Response.json({ items: [] });
  });
  expect(await screen.findByText(/تُستحق على المشتري عند مطابقة القطعة للوصف/)).toBeVisible();
  expect(screen.queryByText(/تُحتسب فقط إذا كانت القطعة مطابقة للوصف وتراجع المشتري/)).toBeNull();
  cleanup();

  // M3 + L9: unsafe legacy photo_url rendered as plain text (no <a>), response evidence visible
  renderRoute('/disputes?disputeId=d_safe', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: MEMBER });
    if (url.startsWith('/api/disputes/d_safe')) {
      return Response.json({
        dispute: {
          id: 'd_safe', orderId: 'o1', buyerId: MEMBER.id, sellerId: 's1', openedById: MEMBER.id, openedByRole: 'buyer',
          reason: 'undisclosed_defect', requestedRemedy: 'full_refund', detailsAr: 'بقعة واضحة بالكم',
          evidence: [{ kind: 'photo_url', labelAr: 'رابط قديم غير آمن', value: 'data:text/plain,abc' }],
          disputedAmountAgorot: 9000, holdActive: true, status: 'responded_under_review',
          responseDueAt: new Date(Date.now() + 86_400_000).toISOString(), refundProcessingStatus: 'none',
          appealCount: 0, canAppeal: false, responseCount: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        },
        responses: [{
          id: 'r1', disputeId: 'd_safe', authorId: 's1', authorAlias: 'البائع', authorRole: 'seller',
          kind: 'evidence', bodyAr: 'صورة الرد التوضيحية', createdAt: new Date().toISOString(),
          evidence: [{ kind: 'photo_url', labelAr: 'صورة الرد', value: 'https://example.com/reply.jpg' }],
          proposedRemedy: null, proposedAmountAgorot: null,
        }],
        order: null, buyerReliability: null,
      });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByText('data:text/plain,abc')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'عرض المرفق' })?.getAttribute('href')).toBe('https://example.com/reply.jpg');
  cleanup();

  // M6: delayed deep-link target calls scrollIntoView
  const scrollSpy = vi.fn();
  Element.prototype.scrollIntoView = scrollSpy;
  renderRoute('/my-listings?orderId=ord_s1', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: MEMBER });
    if (url.startsWith('/api/orders/seller')) {
      return Response.json({
        items: [{
          id: 'ord_s1', checkoutGroupId: 'g1', sellerId: MEMBER.id, sellerChannel: 'personal',
          serviceMode: 'self', fulfillmentMethod: 'shop_pickup', status: 'confirmed_preparing',
          subtotalAgorot: 9000, sellerProceedsAgorot: 8550, confirmByAt: new Date().toISOString(),
          readyByAt: new Date().toISOString(), createdAt: new Date().toISOString(), items: [],
        }],
      });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByText(/ord_s1|#s1/)).toBeVisible();
  expect(scrollSpy).toHaveBeenCalled();
});
