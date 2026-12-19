// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewsPage } from '../../src/web/pages/ReviewsPage';

function renderReviewsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reviews']}>
        <ReviewsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DV-04C Arabic RTL ReviewsPage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows phone verification gate for unverified visitors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).startsWith('/api/auth/me')) {
          return new Response(JSON.stringify({ user: null }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderReviewsPage();
    expect(await screen.findByText('التقييمات المتبادلة (مهلة 7 أيام)')).toBeInTheDocument();
    expect(screen.getByText('دخول وتوثيق الهاتف')).toBeInTheDocument();
  });

  it('lets a buyer select an order, submit a 5-dimension seller review, and view public seller reviews', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'usr_buyer',
              aliasName: 'رندة',
              area: 'جنين',
              role: 'user',
              phoneMasked: '+9705***111',
              phoneVerified: true,
              isAdultConfirmed: true,
              isApprovedMerchant: false,
              merchantApplicationStatus: 'none',
              shopName: null,
              isFlagged: false,
            },
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/reviews/mine')) {
        return new Response(
          JSON.stringify({
            isStaff: false,
            orders: [
              {
                orderId: 'ord_1',
                roleInOrder: 'buyer',
                buyerId: 'usr_buyer',
                buyerAlias: 'رندة',
                sellerId: 'usr_seller',
                sellerDisplayName: 'بوتيك الياسمين',
                sellerChannel: 'merchant',
                subtotalAgorot: 17000,
                paymentStatus: 'collected',
                handedOverAt: '2026-12-01T10:00:00.000Z',
                windowExpiresAt: '2026-12-08T10:00:00.000Z',
                windowOpen: true,
                itemsSummaryAr: 'فستان سهرة أخضر (×1)',
                revealState: {
                  isRevealed: false,
                  revealReason: 'hidden',
                  revealedAtIso: null,
                  windowExpiresAtIso: '2026-12-08T10:00:00.000Z',
                },
                counterpartySubmitted: false,
                myReview: null,
                publicSellerReview: null,
                canSubmitReview: true,
                canReply: false,
                canChallenge: false,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/sellers/usr_seller/reviews')) {
        return new Response(
          JSON.stringify({
            seller: {
              id: 'usr_seller',
              displayName: 'بوتيك الياسمين',
              area: 'جنين',
              isVerifiedMerchant: true,
              completedSalesCount: 4,
            },
            summary: {
              reviewCount: 1,
              averageOverall: 4.8,
              averageAccuracy: 5,
              averageCondition: 4.5,
              averageCommunication: 5,
              averagePreparation: 4.7,
            },
            reviews: [
              {
                id: 'rev_prev',
                reviewerAlias: 'ليلى',
                overallRating: 5,
                accuracyRating: 5,
                conditionRating: 5,
                communicationRating: 5,
                preparationRating: 5,
                commentAr: 'تغليف ممتاز وتعامل راقٍ.',
                moderationStatus: 'published',
                createdAt: '2026-11-25T10:00:00.000Z',
                revealedAt: '2026-11-26T10:00:00.000Z',
                reply: { id: 'rrep_1', bodyAr: 'شكراً جزيلاً!', createdAt: '2026-11-26T12:00:00.000Z' },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === '/api/orders/ord_1/reviews' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            review: { id: 'rev_new' },
            revealState: {
              isRevealed: false,
              revealReason: 'hidden',
              revealedAtIso: null,
              windowExpiresAtIso: '2026-12-08T10:00:00.000Z',
            },
          }),
          { status: 201 },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderReviewsPage();

    expect(await screen.findByText('فستان سهرة أخضر (×1)')).toBeInTheDocument();
    expect(await screen.findByText('تغليف ممتاز وتعامل راقٍ.')).toBeInTheDocument();
    expect(screen.getByText(/معلومات المشتري الخاصة/)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/القطعة مطابقة للقياسات/), {
      target: { value: 'قطعة رائعة ومطابقة للوصف.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال التقييم' }));

    expect(
      await screen.findByText(/سيبقى مخفياً حتى يقيّم الطرف الآخر أو تنتهي مهلة 7 أيام/),
    ).toBeInTheDocument();

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find(
        ([u, i]) => String(u) === '/api/orders/ord_1/reviews' && i?.method === 'POST',
      );
      expect(postCall).toBeTruthy();
    });
  });

  it('lets a seller reply to and challenge a revealed review, and lets staff view private buyer info and resolve challenges', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'usr_staff_seller',
              aliasName: 'مشرف ومالك',
              area: 'جنين',
              role: 'admin',
              phoneMasked: '+9705***999',
              phoneVerified: true,
              isAdultConfirmed: true,
              isApprovedMerchant: false,
              merchantApplicationStatus: 'none',
              shopName: null,
              isFlagged: false,
            },
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/reviews/mine')) {
        return new Response(
          JSON.stringify({
            isStaff: true,
            orders: [
              {
                orderId: 'ord_2',
                roleInOrder: 'seller',
                buyerId: 'usr_buyer_2',
                buyerAlias: 'سارة',
                sellerId: 'usr_staff_seller',
                sellerDisplayName: 'مشرف ومالك',
                sellerChannel: 'personal',
                subtotalAgorot: 9000,
                paymentStatus: 'collected',
                handedOverAt: '2026-12-01T10:00:00.000Z',
                windowExpiresAt: '2026-12-08T10:00:00.000Z',
                windowOpen: true,
                itemsSummaryAr: 'جاكيت جينز (×1)',
                revealState: {
                  isRevealed: true,
                  revealReason: 'both_submitted',
                  revealedAtIso: '2026-12-02T10:00:00.000Z',
                  windowExpiresAtIso: '2026-12-08T10:00:00.000Z',
                },
                counterpartySubmitted: true,
                myReview: {
                  id: 'rev_s2b',
                  reviewerRole: 'seller_to_buyer',
                  visibility: 'private_internal',
                  overallRating: 5,
                  accuracyRating: null,
                  conditionRating: null,
                  communicationRating: null,
                  preparationRating: null,
                  commentAr: null,
                  buyerReliabilityTag: 'reliable_pickup',
                  subjectiveNoteAr: 'التزام ممتاز بالاستلام.',
                  countsAgainstReliability: false,
                  createdAt: '2026-12-02T09:00:00.000Z',
                  revealedAt: '2026-12-02T10:00:00.000Z',
                },
                publicSellerReview: {
                  id: 'rev_b2s',
                  overallRating: 3,
                  accuracyRating: 3,
                  conditionRating: 3,
                  communicationRating: 4,
                  preparationRating: 4,
                  commentAr: 'اللون أغمق قليلاً من الصورة.',
                  moderationStatus: 'published',
                  moderationNoteAr: null,
                  createdAt: '2026-12-02T08:00:00.000Z',
                  revealedAt: '2026-12-02T10:00:00.000Z',
                  reply: null,
                  challenge: null,
                },
                canSubmitReview: false,
                canReply: true,
                canChallenge: true,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/sellers/usr_staff_seller/reviews')) {
        return new Response(
          JSON.stringify({
            seller: {
              id: 'usr_staff_seller',
              displayName: 'مشرف ومالك',
              area: 'جنين',
              isVerifiedMerchant: false,
              completedSalesCount: 2,
            },
            summary: {
              reviewCount: 1,
              averageOverall: 3,
              averageAccuracy: 3,
              averageCondition: 3,
              averageCommunication: 4,
              averagePreparation: 4,
            },
            reviews: [],
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/reviews/buyer/usr_buyer_2/private')) {
        return new Response(
          JSON.stringify({
            buyer: { id: 'usr_buyer_2', aliasName: 'سارة', area: 'جنين' },
            documentedReliability: {
              totalReviews: 1,
              reliablePickupCount: 1,
              punctualCommunicationCount: 0,
              latePickupCount: 0,
              unjustifiedRefusalCount: 0,
              justifiedReturnCount: 1,
              penalizedIncidentCount: 0,
              records: [
                {
                  id: 'rev_s2b',
                  orderId: 'ord_2',
                  sellerAlias: 'مشرف ومالك',
                  buyerReliabilityTag: 'reliable_pickup',
                  countsAgainstReliability: false,
                  revealedAt: '2026-12-02T10:00:00.000Z',
                  createdAt: '2026-12-02T09:00:00.000Z',
                },
              ],
            },
            subjectiveFeedback: [
              {
                id: 'rev_s2b',
                orderId: 'ord_2',
                sellerAlias: 'مشرف ومالك',
                overallRating: 5,
                subjectiveNoteAr: 'التزام ممتاز بالاستلام.',
                revealedAt: '2026-12-02T10:00:00.000Z',
                createdAt: '2026-12-02T09:00:00.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/admin/reviews/challenges') && !init?.method) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'rchl_1',
                reviewId: 'rev_b2s',
                orderId: 'ord_2',
                challengerId: 'usr_staff_seller',
                challengerDisplayName: 'مشرف ومالك',
                reviewerAlias: 'سارة',
                overallRating: 3,
                commentAr: 'اللون أغمق قليلاً من الصورة.',
                reviewModerationStatus: 'published',
                category: 'inaccurate_claim',
                reasonAr: 'الإضاءة كانت طبيعية والوصف دقيق.',
                status: 'open',
                resolutionDecision: null,
                resolutionNoteAr: null,
                createdAt: '2026-12-02T11:00:00.000Z',
                resolvedAt: null,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === '/api/reviews/rev_b2s/reply' && init?.method === 'POST') {
        return new Response(JSON.stringify({ reply: { id: 'rrep_new', bodyAr: 'شكراً لملاحظتك.' } }), {
          status: 201,
        });
      }
      if (url === '/api/reviews/rev_b2s/challenge' && init?.method === 'POST') {
        return new Response(JSON.stringify({ challenge: { id: 'rchl_new', status: 'open' } }), {
          status: 201,
        });
      }
      if (url === '/api/admin/reviews/challenges/rchl_1/resolve' && init?.method === 'POST') {
        return new Response(JSON.stringify({ challenge: { id: 'rchl_1', status: 'dismissed' } }), {
          status: 200,
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderReviewsPage();

    expect(await screen.findByText('جاكيت جينز (×1)')).toBeInTheDocument();
    expect(await screen.findByText(/السجل الداخلي للمشتري: سارة/)).toBeInTheDocument();

    // Post public seller reply
    fireEvent.change(screen.getByPlaceholderText(/اكتب رداً مهنياً عاماً/), {
      target: { value: 'شكراً لملاحظتك وسنحرص على إضاءة أوضح.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'نشر الرد العام' }));
    expect(await screen.findByText('تم نشر الرد العام للبائع بنجاح.')).toBeInTheDocument();

    // Submit challenge
    fireEvent.change(screen.getByPlaceholderText(/وضّح سبب اعتراضك/), {
      target: { value: 'اللون مذكور بدقة في وصف المنتج.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تقديم اعتراض للمراجعة' }));
    expect(await screen.findByText('تم تسجيل اعتراضك وإحالته للمراجعة الإدارية.')).toBeInTheDocument();

    // Admin resolves open challenge
    fireEvent.click(screen.getByRole('button', { name: 'إبقاء التقييم' }));
    expect(await screen.findByText('تم حفظ قرار المراجعة الإدارية للاعتراض.')).toBeInTheDocument();
  });

  it('does not fall back to fetching self as seller when there are no reviewable orders', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'usr_buyer_only',
              aliasName: 'مشتري فقط',
              area: 'جنين',
              role: 'user',
              phoneMasked: '+9705***222',
              phoneVerified: true,
              isAdultConfirmed: true,
              isApprovedMerchant: false,
              merchantApplicationStatus: 'none',
              shopName: null,
              isFlagged: false,
            },
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/reviews/mine')) {
        return new Response(JSON.stringify({ isStaff: false, orders: [] }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderReviewsPage();

    expect(
      await screen.findByText('لا توجد طلبات مكتملة ومُسلّمة مؤهلة للتقييم حالياً.'),
    ).toBeInTheDocument();
    expect(screen.getByText('اختر طلباً لعرض التقييمات العامة للبائع.')).toBeInTheDocument();

    const sellerSelfCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes('/api/sellers/usr_buyer_only/reviews'),
    );
    expect(sellerSelfCalls).toHaveLength(0);
  });

  it('resets stale review, reply, and challenge forms when switching orders and disables pending challenge resolution actions', async () => {
    let resolvePendingChallenge!: (value: Response) => void;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'usr_admin_dual',
              aliasName: 'مشرف مزدوج',
              area: 'جنين',
              role: 'admin',
              phoneMasked: '+9705***777',
              phoneVerified: true,
              isAdultConfirmed: true,
              isApprovedMerchant: false,
              merchantApplicationStatus: 'none',
              shopName: null,
              isFlagged: false,
            },
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/reviews/mine')) {
        return new Response(
          JSON.stringify({
            isStaff: true,
            orders: [
              {
                orderId: 'ord_a',
                roleInOrder: 'buyer',
                buyerId: 'usr_admin_dual',
                buyerAlias: 'مشرف مزدوج',
                sellerId: 'usr_seller_a',
                sellerDisplayName: 'بائع أ',
                sellerChannel: 'personal',
                subtotalAgorot: 8000,
                paymentStatus: 'collected',
                handedOverAt: '2026-12-01T10:00:00.000Z',
                windowExpiresAt: '2026-12-08T10:00:00.000Z',
                windowOpen: true,
                itemsSummaryAr: 'طلب أول (×1)',
                revealState: {
                  isRevealed: false,
                  revealReason: 'hidden',
                  revealedAtIso: null,
                  windowExpiresAtIso: '2026-12-08T10:00:00.000Z',
                },
                myReview: null,
                publicSellerReview: null,
                canSubmitReview: true,
                canReply: false,
                canChallenge: false,
              },
              {
                orderId: 'ord_b',
                roleInOrder: 'buyer',
                buyerId: 'usr_admin_dual',
                buyerAlias: 'مشرف مزدوج',
                sellerId: 'usr_seller_b',
                sellerDisplayName: 'بائع ب',
                sellerChannel: 'personal',
                subtotalAgorot: 9000,
                paymentStatus: 'collected',
                handedOverAt: '2026-12-01T11:00:00.000Z',
                windowExpiresAt: '2026-12-08T11:00:00.000Z',
                windowOpen: true,
                itemsSummaryAr: 'طلب ثانٍ (×1)',
                revealState: {
                  isRevealed: false,
                  revealReason: 'hidden',
                  revealedAtIso: null,
                  windowExpiresAtIso: '2026-12-08T11:00:00.000Z',
                },
                myReview: null,
                publicSellerReview: null,
                canSubmitReview: true,
                canReply: false,
                canChallenge: false,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/sellers/')) {
        return new Response(
          JSON.stringify({
            seller: {
              id: 'usr_seller_a',
              displayName: 'بائع',
              area: 'جنين',
              isVerifiedMerchant: false,
              completedSalesCount: 1,
            },
            summary: {
              reviewCount: 0,
              averageOverall: 0,
              averageAccuracy: 0,
              averageCondition: 0,
              averageCommunication: 0,
              averagePreparation: 0,
            },
            reviews: [],
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/reviews/buyer/')) {
        return new Response(
          JSON.stringify({
            buyer: { id: 'usr_admin_dual', aliasName: 'مشرف مزدوج', area: 'جنين' },
            documentedReliability: {
              totalReviews: 0,
              reliablePickupCount: 0,
              punctualCommunicationCount: 0,
              latePickupCount: 0,
              unjustifiedRefusalCount: 0,
              justifiedReturnCount: 0,
              penalizedIncidentCount: 0,
              records: [],
            },
            subjectiveFeedback: [],
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/admin/reviews/challenges') && !init?.method) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'rchl_pending',
                reviewId: 'rev_x',
                orderId: 'ord_x',
                challengerId: 'usr_seller_a',
                challengerDisplayName: 'بائع أ',
                reviewerAlias: 'سارة',
                overallRating: 2,
                commentAr: 'تعليق قيد المراجعة.',
                reviewModerationStatus: 'published',
                category: 'inaccurate_claim',
                reasonAr: 'سبب الاعتراض.',
                status: 'open',
                resolutionDecision: null,
                resolutionNoteAr: null,
                createdAt: '2026-12-02T11:00:00.000Z',
                resolvedAt: null,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === '/api/admin/reviews/challenges/rchl_pending/resolve' && init?.method === 'POST') {
        return new Promise<Response>((resolve) => {
          resolvePendingChallenge = resolve;
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderReviewsPage();

    expect(await screen.findByText('طلب أول (×1)')).toBeInTheDocument();

    // Fill stale comment & rating on Order A
    const commentBox = screen.getByPlaceholderText(/القطعة مطابقة للقياسات/) as HTMLTextAreaElement;
    fireEvent.change(commentBox, { target: { value: 'تعليق خاص بالطلب الأول' } });
    fireEvent.change(screen.getByLabelText('التجربة العامة'), { target: { value: '2' } });
    expect(commentBox.value).toBe('تعليق خاص بالطلب الأول');

    // Switch to Order B -> form resets
    fireEvent.click(screen.getByRole('button', { name: /طلب ثانٍ/ }));
    await waitFor(() => {
      expect((screen.getByPlaceholderText(/القطعة مطابقة للقياسات/) as HTMLTextAreaElement).value).toBe('');
      expect((screen.getByLabelText('التجربة العامة') as HTMLSelectElement).value).toBe('5');
    });

    // Click resolve action -> all 3 resolution buttons become disabled while pending
    const keepBtn = await screen.findByRole('button', { name: 'إبقاء التقييم' });
    const redactBtn = screen.getByRole('button', { name: 'حجب التعليق فقط' });
    const removeBtn = screen.getByRole('button', { name: 'إزالة التقييم' });

    fireEvent.click(keepBtn);
    await waitFor(() => {
      expect(keepBtn).toBeDisabled();
      expect(redactBtn).toBeDisabled();
      expect(removeBtn).toBeDisabled();
    });

    resolvePendingChallenge(
      new Response(JSON.stringify({ challenge: { id: 'rchl_pending', status: 'dismissed' } }), {
        status: 200,
      }),
    );
    expect(await screen.findByText('تم حفظ قرار المراجعة الإدارية للاعتراض.')).toBeInTheDocument();
  });
});
