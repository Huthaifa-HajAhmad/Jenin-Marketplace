// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReturnTerms } from '../../src/web/components/ReturnTerms';
import { LEDGER_ENTRY_LABELS_AR, labelOrFallback } from '../../src/web/lib/formatters';
import { DisputesPage } from '../../src/web/pages/DisputesPage';

function renderDisputesPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/disputes']}>
        <Routes>
          <Route path="/disputes" element={<DisputesPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DV-04 / DV-04B Arabic RTL DisputesPage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('requires phone verification for guests on /disputes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).startsWith('/api/auth/me')) {
          return new Response(JSON.stringify({ user: null }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderDisputesPage();

    expect(await screen.findByRole('heading', { name: 'سجّل الدخول لفتح شكوى' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'سجّل الدخول للمتابعة' })).toHaveAttribute('href', '/auth?return');
  });

  it('lets a verified buyer select an accessible order, open a private complaint, and submit a single appeal', async () => {
    let openedOnce = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.startsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'usr_b1',
              aliasName: 'ليلى',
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

      if (url === '/api/disputes/orders') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'ord_101',
                checkoutGroupId: 'grp_1',
                buyerAlias: 'ليلى',
                sellerId: 'usr_s1',
                sellerDisplayName: 'بوتيك جنين',
                sellerChannel: 'merchant',
                status: 'completed',
                paymentStatus: 'collected',
                custodyStatus: 'handed_over',
                subtotalAgorot: 17000,
                deliveryFeeAgorot: 0,
                returnPolicyCode: 'merchant_48h_fit',
                returnWindowHours: 48,
                isDisputed: openedOnce,
                handedOverAt: '2026-12-01T10:00:00.000Z',
                createdAt: '2026-12-01T08:00:00.000Z',
                primaryTitleAr: 'فستان صوفي أخضر',
                itemCount: 1,
                actorRole: 'buyer',
                activeDisputeId: openedOnce ? 'dsp_1' : null,
                canOpenDispute: !openedOnce,
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url === '/api/disputes' && method === 'POST') {
        openedOnce = true;
        return new Response(
          JSON.stringify({
            dispute: {
              id: 'dsp_1',
              orderId: 'ord_101',
              buyerId: 'usr_b1',
              sellerId: 'usr_s1',
              buyerAlias: 'ليلى',
              sellerDisplayName: 'بوتيك جنين',
              primaryTitleAr: 'فستان صوفي أخضر',
              openedById: 'usr_b1',
              openedByRole: 'buyer',
              reason: 'undisclosed_defect',
              requestedRemedy: 'full_refund',
              detailsAr: 'يوجد عيب غير معلن في السحاب الخلفي.',
              evidence: [],
              disputedAmountAgorot: 17000,
              holdId: 'dhl_1',
              holdActive: true,
              status: 'decided',
              responseDueAt: '2026-12-03T10:00:00.000Z',
              isResponseOverdue: false,
              respondedAt: null,
              decidedRemedy: 'dismissed',
              decidedRefundAgorot: 0,
              decisionSummaryAr: 'قرار أولي',
              decidedAt: '2026-12-02T10:00:00.000Z',
              refundProcessingStatus: 'not_applicable',
              appealCount: 0,
              canAppeal: true,
              appealedById: null,
              appealReasonAr: null,
              appealedAt: null,
              appealDecisionAr: null,
              appealDecidedAt: null,
              holdReleasedAt: null,
              responseCount: 0,
              createdAt: '2026-12-01T11:00:00.000Z',
              updatedAt: '2026-12-01T11:00:00.000Z',
            },
            holdPlaced: true,
            heldAmountAgorot: 16150,
            invalidatedBatches: 0,
          }),
          { status: 201 },
        );
      }

      if (url.startsWith('/api/disputes?')) {
        return new Response(
          JSON.stringify({
            items: openedOnce
              ? [
                  {
                    id: 'dsp_1',
                    orderId: 'ord_101',
                    buyerId: 'usr_b1',
                    sellerId: 'usr_s1',
                    buyerAlias: 'ليلى',
                    sellerDisplayName: 'بوتيك جنين',
                    primaryTitleAr: 'فستان صوفي أخضر',
                    openedById: 'usr_b1',
                    openedByRole: 'buyer',
                    reason: 'undisclosed_defect',
                    requestedRemedy: 'full_refund',
                    detailsAr: 'يوجد عيب غير معلن في السحاب الخلفي.',
                    evidence: [],
                    disputedAmountAgorot: 17000,
                    holdId: 'dhl_1',
                    holdActive: true,
                    status: 'decided',
                    responseDueAt: '2026-12-03T10:00:00.000Z',
                    isResponseOverdue: false,
                    respondedAt: null,
                    decidedRemedy: 'dismissed',
                    decidedRefundAgorot: 0,
                    decisionSummaryAr: 'قرار أولي',
                    decidedAt: '2026-12-02T10:00:00.000Z',
                    refundProcessingStatus: 'not_applicable',
                    appealCount: 0,
                    canAppeal: true,
                    appealedById: null,
                    appealReasonAr: null,
                    appealedAt: null,
                    appealDecisionAr: null,
                    appealDecidedAt: null,
                    holdReleasedAt: null,
                    responseCount: 0,
                    createdAt: '2026-12-01T11:00:00.000Z',
                    updatedAt: '2026-12-01T11:00:00.000Z',
                  },
                ]
              : [],
          }),
          { status: 200 },
        );
      }

      if (url === '/api/disputes/dsp_1') {
        return new Response(
          JSON.stringify({
            dispute: {
              id: 'dsp_1',
              orderId: 'ord_101',
              buyerId: 'usr_b1',
              sellerId: 'usr_s1',
              buyerAlias: 'ليلى',
              sellerDisplayName: 'بوتيك جنين',
              primaryTitleAr: 'فستان صوفي أخضر',
              openedById: 'usr_b1',
              openedByRole: 'buyer',
              reason: 'undisclosed_defect',
              requestedRemedy: 'full_refund',
              detailsAr: 'يوجد عيب غير معلن في السحاب الخلفي.',
              evidence: [],
              disputedAmountAgorot: 17000,
              holdId: 'dhl_1',
              holdActive: true,
              status: 'decided',
              responseDueAt: '2026-12-03T10:00:00.000Z',
              isResponseOverdue: false,
              respondedAt: null,
              decidedRemedy: 'dismissed',
              decidedRefundAgorot: 0,
              decisionSummaryAr: 'قرار أولي',
              decidedAt: '2026-12-02T10:00:00.000Z',
              refundProcessingStatus: 'not_applicable',
              appealCount: 0,
              canAppeal: true,
              appealedById: null,
              appealReasonAr: null,
              appealedAt: null,
              appealDecisionAr: null,
              appealDecidedAt: null,
              holdReleasedAt: null,
              responseCount: 0,
              createdAt: '2026-12-01T11:00:00.000Z',
              updatedAt: '2026-12-01T11:00:00.000Z',
            },
            order: null,
            activeHold: { id: 'dhl_1', amountAgorot: 16150, status: 'active', openedAt: '2026-12-01T11:00:00.000Z' },
            responses: [],
          }),
          { status: 200 },
        );
      }

      if (url === '/api/disputes/dsp_1/appeal' && method === 'POST') {
        return new Response(
          JSON.stringify({
            dispute: { id: 'dsp_1', status: 'appealed', appealCount: 1, canAppeal: false },
          }),
          { status: 200 },
        );
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    renderDisputesPage();

    await screen.findByText(/فستان صوفي أخضر/);
    const orderSelect = screen.getByLabelText('اختر الطلب المتاح');
    fireEvent.change(orderSelect, { target: { value: 'ord_101' } });

    // Merchant return policy is displayed for selected merchant order
    expect(await screen.findByText(/48 ساعة من الاستلام/)).toBeInTheDocument();

    const detailsInput = screen.getByLabelText('تفاصيل الشكوى والأدلة');
    fireEvent.change(detailsInput, { target: { value: 'يوجد عيب غير معلن في السحاب الخلفي.' } });
    fireEvent.click(screen.getByRole('button', { name: 'فتح شكوى خاصة وتجميد التسوية' }));

    expect(
      await screen.findByText(/تم تسجيل الشكوى الخاصة وتجميد مستحقات الطلب من التسوية الأسبوعية/),
    ).toBeInTheDocument();

    // Appeal box appears when decided & appealCount === 0
    const appealInput = await screen.findByLabelText('سبب الاستئناف');
    fireEvent.change(appealInput, { target: { value: 'أرفقت صورة توضح العيب بوضوح في السحاب.' } });
    fireEvent.click(screen.getByRole('button', { name: 'تقديم الاستئناف الوحيد' }));

    await waitFor(() => {
      const calls = fetchMock.mock.calls.map(([u, i]) => `${i?.method ?? 'GET'} ${String(u)}`);
      expect(calls).toContain('POST /api/disputes/dsp_1/appeal');
    });
  });

  it('shows staff cases queue, adjudicates with hold kept for refund, and exposes private buyer reliability only to staff', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.startsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'usr_admin',
              aliasName: 'مشرف جنين',
              area: 'جنين',
              role: 'admin',
              phoneMasked: '+9705***000',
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

      if (url === '/api/disputes/orders') {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }

      if (url.startsWith('/api/disputes?')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }

      if (url.startsWith('/api/admin/disputes') && method === 'GET') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'dsp_staff_1',
                orderId: 'ord_202',
                buyerId: 'usr_b2',
                sellerId: 'usr_s2',
                buyerAlias: 'نور',
                sellerDisplayName: 'أم عمر',
                primaryTitleAr: 'جاكيت جينز أزرق',
                openedById: 'usr_b2',
                openedByRole: 'buyer',
                reason: 'measurement_mismatch',
                requestedRemedy: 'full_refund',
                detailsAr: 'القياسات غير مطابقة للإعلان.',
                evidence: [],
                disputedAmountAgorot: 9000,
                holdId: 'dhl_2',
                holdActive: true,
                status: 'responded_under_review',
                responseDueAt: '2026-12-03T10:00:00.000Z',
                isResponseOverdue: false,
                respondedAt: '2026-12-01T14:00:00.000Z',
                decidedRemedy: null,
                decidedRefundAgorot: null,
                decisionSummaryAr: null,
                decidedAt: null,
                refundProcessingStatus: 'not_applicable',
                appealCount: 0,
                canAppeal: false,
                appealedById: null,
                appealReasonAr: null,
                appealedAt: null,
                appealDecisionAr: null,
                appealDecidedAt: null,
                holdReleasedAt: null,
                responseCount: 1,
                createdAt: '2026-12-01T10:00:00.000Z',
                updatedAt: '2026-12-01T14:00:00.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url === '/api/disputes/dsp_staff_1') {
        return new Response(
          JSON.stringify({
            dispute: {
              id: 'dsp_staff_1',
              orderId: 'ord_202',
              buyerId: 'usr_b2',
              sellerId: 'usr_s2',
              buyerAlias: 'نور',
              sellerDisplayName: 'أم عمر',
              primaryTitleAr: 'جاكيت جينز أزرق',
              openedById: 'usr_b2',
              openedByRole: 'buyer',
              reason: 'measurement_mismatch',
              requestedRemedy: 'full_refund',
              detailsAr: 'القياسات غير مطابقة للإعلان.',
              evidence: [],
              disputedAmountAgorot: 9000,
              holdId: 'dhl_2',
              holdActive: true,
              status: 'responded_under_review',
              responseDueAt: '2026-12-03T10:00:00.000Z',
              isResponseOverdue: false,
              respondedAt: '2026-12-01T14:00:00.000Z',
              decidedRemedy: null,
              decidedRefundAgorot: null,
              decisionSummaryAr: null,
              decidedAt: null,
              refundProcessingStatus: 'not_applicable',
              appealCount: 0,
              canAppeal: false,
              appealedById: null,
              appealReasonAr: null,
              appealedAt: null,
              appealDecisionAr: null,
              appealDecidedAt: null,
              holdReleasedAt: null,
              responseCount: 1,
              createdAt: '2026-12-01T10:00:00.000Z',
              updatedAt: '2026-12-01T14:00:00.000Z',
            },
            order: null,
            activeHold: { id: 'dhl_2', amountAgorot: 8550, status: 'active', openedAt: '2026-12-01T10:00:00.000Z' },
            responses: [],
            buyerReliability: {
              buyerId: 'usr_b2',
              isPrivate: true,
              summary: {
                tier: 'normal',
                tierLabelAr: 'عادي — سجل سليم',
                unjustifiedCount90d: 0,
                justifiedCount90d: 1,
                emergencyCount90d: 0,
                totalEvents: 1,
                requiresDeliveryPrepayment: false,
                codRestricted: false,
                shopPickupAllowed: true,
                windowDays: 90,
              },
              events: [],
            },
          }),
          { status: 200 },
        );
      }

      if (url === '/api/admin/disputes/dsp_staff_1/decide' && method === 'POST') {
        return new Response(
          JSON.stringify({
            dispute: { id: 'dsp_staff_1', status: 'decided', refundProcessingStatus: 'pending_cash_refund' },
            holdKeptForRefund: true,
            holdReleased: false,
          }),
          { status: 200 },
        );
      }

      if (url === '/api/admin/reliability/events' && method === 'POST') {
        return new Response(
          JSON.stringify({
            eventId: 'bre_1',
            countsAgainstReliability: false,
            reliability: {
              buyerId: 'usr_b2',
              isPrivate: true,
              summary: {
                tier: 'normal',
                tierLabelAr: 'عادي — سجل سليم',
                unjustifiedCount90d: 0,
                justifiedCount90d: 2,
                emergencyCount90d: 0,
                totalEvents: 2,
                requiresDeliveryPrepayment: false,
                codRestricted: false,
                shopPickupAllowed: true,
                windowDays: 90,
              },
              events: [],
            },
          }),
          { status: 201 },
        );
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    renderDisputesPage();

    const staffTabBtn = await screen.findByRole('tab', { name: /قضايا الإدارة/ });
    fireEvent.click(staffTabBtn);

    expect(await screen.findByText('سجل موثوقية المشتري الخاص (للإدارة فقط)')).toBeInTheDocument();
    expect(screen.getByText('عادي — سجل سليم')).toBeInTheDocument();

    const summaryInput = screen.getByLabelText('أسباب وتفاصيل القرار');
    fireEvent.change(summaryInput, {
      target: { value: 'القياسات غير مطابقة للإعلان، يستحق المشتري استرداداً كاملاً.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تسجيل قرار الإدارة' }));

    expect(
      await screen.findByText(/تم تسجيل قرار الاسترداد، وبقي تعليق التسوية نشطاً/),
    ).toBeInTheDocument();

    const relNotesInput = screen.getByLabelText('ملاحظات سجل الموثوقية');
    fireEvent.change(relNotesInput, { target: { value: 'رفض مبرّر بسبب خطأ القياسات.' } });
    fireEvent.click(screen.getByRole('button', { name: 'توثيق واقعة الموثوقية' }));

    expect(
      await screen.findByText(/تم توثيق الرفض المبرّر دون أي تأثير سلبي على موثوقية المشتري/),
    ).toBeInTheDocument();
  });

  it('provides Arabic labels for partial refund ledger entries', () => {
    expect(labelOrFallback(LEDGER_ENTRY_LABELS_AR, 'partial_refund_gross_reversal')).not.toBe(
      'partial_refund_gross_reversal',
    );
    expect(labelOrFallback(LEDGER_ENTRY_LABELS_AR, 'partial_refund_commission_reversal')).not.toBe(
      'partial_refund_commission_reversal',
    );
    expect(LEDGER_ENTRY_LABELS_AR.partial_refund_gross_reversal).toMatch(/جزئي/);
    expect(LEDGER_ENTRY_LABELS_AR.partial_refund_commission_reversal).toMatch(/عمولة/);
  });

  it('uses order snapshot return terms when available in ReturnTerms', () => {
    const { rerender } = render(
      <ReturnTerms
        channel="personal"
        returnPolicyCode="merchant_48h_fit"
        returnWindowHours={72}
      />,
    );
    expect(screen.getByText(/72 ساعة من الاستلام/)).toBeInTheDocument();

    rerender(
      <ReturnTerms
        channel="merchant"
        returnPolicyCode="individual_discretion"
        returnWindowHours={24}
      />,
    );
    expect(screen.getByText(/الإرجاع بموافقة البائع/)).toBeInTheDocument();
    expect(screen.getByText(/24 ساعة من الاستلام/)).toBeInTheDocument();
  });

  it('parses Arabic decimal amounts, blocks invalid/empty partial amounts, and renders bidi-safe currency', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.startsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'usr_admin',
              aliasName: 'مشرف جنين',
              area: 'جنين',
              role: 'admin',
              phoneMasked: '+9705***000',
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

      if (url === '/api/disputes/orders') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'ord_snap',
                checkoutGroupId: 'grp_snap',
                buyerAlias: 'نور',
                sellerId: 'usr_s2',
                sellerDisplayName: 'بوتيك جنين',
                sellerChannel: 'personal',
                status: 'completed',
                paymentStatus: 'collected',
                custodyStatus: 'handed_over',
                subtotalAgorot: 12550,
                deliveryFeeAgorot: 0,
                returnPolicyCode: 'merchant_48h_fit',
                returnWindowHours: 72,
                isDisputed: false,
                handedOverAt: '2026-12-01T10:00:00.000Z',
                createdAt: '2026-12-01T08:00:00.000Z',
                primaryTitleAr: 'معطف شتوي بيج',
                itemCount: 1,
                actorRole: 'staff',
                activeDisputeId: null,
                canOpenDispute: true,
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.startsWith('/api/disputes?')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }

      if (url.startsWith('/api/admin/disputes') && method === 'GET') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'dsp_amt_1',
                orderId: 'ord_amt_1',
                buyerId: 'usr_b2',
                sellerId: 'usr_s2',
                buyerAlias: 'نور',
                sellerDisplayName: 'أم عمر',
                primaryTitleAr: 'جاكيت جينز أزرق',
                openedById: 'usr_b2',
                openedByRole: 'buyer',
                reason: 'measurement_mismatch',
                requestedRemedy: 'partial_refund',
                detailsAr: 'القياسات غير مطابقة للإعلان.',
                evidence: [],
                disputedAmountAgorot: 9000,
                holdId: 'dhl_amt',
                holdActive: true,
                status: 'responded_under_review',
                responseDueAt: '2026-12-03T10:00:00.000Z',
                isResponseOverdue: false,
                respondedAt: '2026-12-01T14:00:00.000Z',
                decidedRemedy: 'partial_refund',
                decidedRefundAgorot: 4550,
                decisionSummaryAr: 'قرار مبدئي',
                decidedAt: '2026-12-02T10:00:00.000Z',
                refundProcessingStatus: 'not_applicable',
                appealCount: 0,
                canAppeal: false,
                appealedById: null,
                appealReasonAr: null,
                appealedAt: null,
                appealDecisionAr: null,
                appealDecidedAt: null,
                holdReleasedAt: null,
                responseCount: 1,
                createdAt: '2026-12-01T10:00:00.000Z',
                updatedAt: '2026-12-01T14:00:00.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url === '/api/disputes/dsp_amt_1') {
        return new Response(
          JSON.stringify({
            dispute: {
              id: 'dsp_amt_1',
              orderId: 'ord_amt_1',
              buyerId: 'usr_b2',
              sellerId: 'usr_s2',
              buyerAlias: 'نور',
              sellerDisplayName: 'أم عمر',
              primaryTitleAr: 'جاكيت جينز أزرق',
              openedById: 'usr_b2',
              openedByRole: 'buyer',
              reason: 'measurement_mismatch',
              requestedRemedy: 'partial_refund',
              detailsAr: 'القياسات غير مطابقة للإعلان.',
              evidence: [],
              disputedAmountAgorot: 9000,
              holdId: 'dhl_amt',
              holdActive: true,
              status: 'responded_under_review',
              responseDueAt: '2026-12-03T10:00:00.000Z',
              isResponseOverdue: false,
              respondedAt: '2026-12-01T14:00:00.000Z',
              decidedRemedy: 'partial_refund',
              decidedRefundAgorot: 4550,
              decisionSummaryAr: 'قرار مبدئي',
              decidedAt: '2026-12-02T10:00:00.000Z',
              refundProcessingStatus: 'not_applicable',
              appealCount: 0,
              canAppeal: false,
              appealedById: null,
              appealReasonAr: null,
              appealedAt: null,
              appealDecisionAr: null,
              appealDecidedAt: null,
              holdReleasedAt: null,
              responseCount: 1,
              createdAt: '2026-12-01T10:00:00.000Z',
              updatedAt: '2026-12-01T14:00:00.000Z',
            },
            order: {
              id: 'ord_amt_1',
              sellerChannel: 'individual',
              serviceMode: 'self',
              fulfillmentMethod: 'shop_pickup',
              status: 'completed',
              paymentStatus: 'collected',
              custodyStatus: 'handed_over',
              subtotalAgorot: 9000,
              deliveryFeeAgorot: 0,
              returnPolicyCode: 'merchant_48h_fit',
              returnWindowHours: 72,
              isDisputed: true,
              handedOverAt: '2026-12-01T10:00:00.000Z',
              items: [],
            },
            activeHold: { id: 'dhl_amt', amountAgorot: 8550, status: 'active', openedAt: '2026-12-01T10:00:00.000Z' },
            responses: [
              {
                id: 'rsp_1',
                disputeId: 'dsp_amt_1',
                authorId: 'usr_s2',
                authorAlias: 'أم عمر',
                authorRole: 'seller',
                kind: 'agreement_proposal',
                bodyAr: 'أقترح استرداداً جزئياً.',
                evidence: [],
                proposedRemedy: 'partial_refund',
                proposedAmountAgorot: 3025,
                createdAt: '2026-12-01T14:00:00.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url === '/api/disputes/dsp_amt_1/responses' && method === 'POST') {
        return new Response(JSON.stringify({ responseId: 'rsp_2', status: 'responded_under_review' }), {
          status: 201,
        });
      }

      if (url === '/api/admin/disputes/dsp_amt_1/decide' && method === 'POST') {
        return new Response(
          JSON.stringify({
            dispute: { id: 'dsp_amt_1', status: 'decided', refundProcessingStatus: 'pending_cash_refund' },
            holdKeptForRefund: true,
            holdReleased: false,
          }),
          { status: 200 },
        );
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    renderDisputesPage();

    // Order dropdown option uses bidi-isolated currency
    const orderOption = await screen.findByRole('option', { name: /معطف شتوي بيج/, hidden: true });
    expect(orderOption.textContent).toContain('\u2066₪125.50\u2069');

    // Switch to staff queue
    fireEvent.click(await screen.findByRole('tab', { name: /قضايا الإدارة/ }));

    // Bidi-safe <bdi dir="ltr"> for decidedRefundAgorot and proposedAmountAgorot
    const decidedAmountNode = await screen.findByText('₪45.50');
    expect(decidedAmountNode.tagName.toLowerCase()).toBe('bdi');
    expect(decidedAmountNode).toHaveAttribute('dir', 'ltr');

    const proposedAmountNode = screen.getByText('₪30.25');
    expect(proposedAmountNode.tagName.toLowerCase()).toBe('bdi');
    expect(proposedAmountNode).toHaveAttribute('dir', 'ltr');

    // Detail view renders order snapshot return terms (72h merchant policy despite individual channel)
    expect(screen.getByText(/72 ساعة من الاستلام/)).toBeInTheDocument();

    // Agreement proposal: empty partial amount must NOT call API
    fireEvent.change(screen.getByLabelText('إضافة رد أو دليل أو مقترح اتفاق ودي'), {
      target: { value: 'نقترح تسوية جزئية مناسبة.' },
    });
    fireEvent.click(screen.getByLabelText('تقديم هذا الرد كمقترح اتفاق ودي للطرف الآخر'));
    const proposalAmountInput = screen.getByLabelText('المبلغ المقترح بالشيكل');
    expect(proposalAmountInput).toHaveAttribute('type', 'text');
    expect(proposalAmountInput).toHaveAttribute('inputmode', 'decimal');

    fireEvent.click(screen.getByRole('button', { name: 'إرسال الرد' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/مبلغ الاسترداد الجزئي/);
    expect(
      fetchMock.mock.calls.some(([u, i]) => String(u).endsWith('/responses') && i?.method === 'POST'),
    ).toBe(false);

    // Agreement proposal: Arabic-Indic decimal parses via parseShekelsToAgorot
    fireEvent.change(proposalAmountInput, { target: { value: '٤٥٫٥' } });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال الرد' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([u, i]) => String(u).endsWith('/responses') && i?.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        kind: 'agreement_proposal',
        proposedRemedy: 'partial_refund',
        proposedAmountAgorot: 4550,
      });
    });

    // Staff decide: partial_refund with invalid text must NOT default to full
    fireEvent.change(screen.getByLabelText('قرار الإدارة'), { target: { value: 'partial_refund' } });
    const decideAmountInput = screen.getByLabelText('مبلغ الاسترداد المقرر بالشيكل');
    expect(decideAmountInput).toHaveAttribute('type', 'text');
    expect(decideAmountInput).toHaveAttribute('inputmode', 'decimal');
    fireEvent.change(decideAmountInput, { target: { value: 'غير صالح' } });
    fireEvent.change(screen.getByLabelText('أسباب وتفاصيل القرار'), {
      target: { value: 'يستحق المشتري استرداداً جزئياً بسبب العيب البسيط.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تسجيل قرار الإدارة' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/مبلغ الاسترداد غير صالح/);
    expect(
      fetchMock.mock.calls.some(([u, i]) => String(u).endsWith('/decide') && i?.method === 'POST'),
    ).toBe(false);

    // Staff decide: Arabic-Indic decimal parses properly
    fireEvent.change(decideAmountInput, { target: { value: '٣٥٫٢٥' } });
    fireEvent.click(screen.getByRole('button', { name: 'تسجيل قرار الإدارة' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([u, i]) => String(u).endsWith('/decide') && i?.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        decidedRemedy: 'partial_refund',
        decidedRefundAgorot: 3525,
      });
    });
  });

  it('supports appeal refund amount input and blocks invalid/empty partial appeal refund', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.startsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'usr_admin',
              aliasName: 'مشرف جنين',
              area: 'جنين',
              role: 'admin',
              phoneMasked: '+9705***000',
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

      if (url === '/api/disputes/orders' || url.startsWith('/api/disputes?')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }

      if (url.startsWith('/api/admin/disputes') && method === 'GET') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'dsp_app_1',
                orderId: 'ord_app_1',
                buyerId: 'usr_b2',
                sellerId: 'usr_s2',
                buyerAlias: 'نور',
                sellerDisplayName: 'أم عمر',
                primaryTitleAr: 'حقيبة جلدية',
                openedById: 'usr_b2',
                openedByRole: 'buyer',
                reason: 'undisclosed_defect',
                requestedRemedy: 'full_refund',
                detailsAr: 'خدش غير معلن.',
                evidence: [],
                disputedAmountAgorot: 10000,
                holdId: 'dhl_app',
                holdActive: true,
                status: 'appealed',
                responseDueAt: '2026-12-03T10:00:00.000Z',
                isResponseOverdue: false,
                respondedAt: '2026-12-01T14:00:00.000Z',
                decidedRemedy: 'dismissed',
                decidedRefundAgorot: 0,
                decisionSummaryAr: 'رفض أولي',
                decidedAt: '2026-12-02T10:00:00.000Z',
                refundProcessingStatus: 'not_applicable',
                appealCount: 1,
                canAppeal: false,
                appealedById: 'usr_b2',
                appealReasonAr: 'أرفقت صور واضحة للخدش.',
                appealedAt: '2026-12-02T12:00:00.000Z',
                appealDecisionAr: null,
                appealDecidedAt: null,
                holdReleasedAt: null,
                responseCount: 1,
                createdAt: '2026-12-01T10:00:00.000Z',
                updatedAt: '2026-12-02T12:00:00.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url === '/api/disputes/dsp_app_1') {
        return new Response(
          JSON.stringify({
            dispute: {
              id: 'dsp_app_1',
              orderId: 'ord_app_1',
              buyerId: 'usr_b2',
              sellerId: 'usr_s2',
              buyerAlias: 'نور',
              sellerDisplayName: 'أم عمر',
              primaryTitleAr: 'حقيبة جلدية',
              openedById: 'usr_b2',
              openedByRole: 'buyer',
              reason: 'undisclosed_defect',
              requestedRemedy: 'full_refund',
              detailsAr: 'خدش غير معلن.',
              evidence: [],
              disputedAmountAgorot: 10000,
              holdId: 'dhl_app',
              holdActive: true,
              status: 'appealed',
              responseDueAt: '2026-12-03T10:00:00.000Z',
              isResponseOverdue: false,
              respondedAt: '2026-12-01T14:00:00.000Z',
              decidedRemedy: 'dismissed',
              decidedRefundAgorot: 0,
              decisionSummaryAr: 'رفض أولي',
              decidedAt: '2026-12-02T10:00:00.000Z',
              refundProcessingStatus: 'not_applicable',
              appealCount: 1,
              canAppeal: false,
              appealedById: 'usr_b2',
              appealReasonAr: 'أرفقت صور واضحة للخدش.',
              appealedAt: '2026-12-02T12:00:00.000Z',
              appealDecisionAr: null,
              appealDecidedAt: null,
              holdReleasedAt: null,
              responseCount: 1,
              createdAt: '2026-12-01T10:00:00.000Z',
              updatedAt: '2026-12-02T12:00:00.000Z',
            },
            order: null,
            activeHold: { id: 'dhl_app', amountAgorot: 9500, status: 'active', openedAt: '2026-12-01T10:00:00.000Z' },
            responses: [],
          }),
          { status: 200 },
        );
      }

      if (url === '/api/admin/disputes/dsp_app_1/appeal-decision' && method === 'POST') {
        return new Response(
          JSON.stringify({
            dispute: { id: 'dsp_app_1', status: 'final_closed', refundProcessingStatus: 'pending_cash_refund' },
            holdKeptForRefund: true,
            holdReleased: false,
          }),
          { status: 200 },
        );
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    renderDisputesPage();

    fireEvent.click(await screen.findByRole('tab', { name: /قضايا الإدارة/ }));

    fireEvent.change(await screen.findByLabelText('نتيجة الاستئناف'), { target: { value: 'modified' } });
    fireEvent.change(screen.getByLabelText('الحل النهائي بعد الاستئناف'), {
      target: { value: 'partial_refund' },
    });

    const appealAmountInput = screen.getByLabelText('مبلغ الاسترداد النهائي بالشيكل');
    expect(appealAmountInput).toHaveAttribute('type', 'text');
    expect(appealAmountInput).toHaveAttribute('inputmode', 'decimal');

    fireEvent.change(screen.getByLabelText('قرار الاستئناف النهائي'), {
      target: { value: 'تم تعديل القرار إلى استرداد جزئي بناءً على الصور.' },
    });

    // Empty partial appeal refund must not submit
    fireEvent.click(screen.getByRole('button', { name: 'اعتماد القرار النهائي وإغلاق القضية' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/مبلغ الاسترداد الجزئي/);
    expect(
      fetchMock.mock.calls.some(([u, i]) => String(u).endsWith('/appeal-decision') && i?.method === 'POST'),
    ).toBe(false);

    // Valid Arabic-Indic partial appeal refund submits decidedRefundAgorot
    fireEvent.change(appealAmountInput, { target: { value: '٦٠٫٥' } });
    fireEvent.click(screen.getByRole('button', { name: 'اعتماد القرار النهائي وإغلاق القضية' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([u, i]) => String(u).endsWith('/appeal-decision') && i?.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        outcome: 'modified',
        decidedRemedy: 'partial_refund',
        decidedRefundAgorot: 6050,
      });
    });
  });

  it.each([false, true])('executes partial and full dispute refunds with staff receipts set to %s', async staffReceipts => {
    const makeDispute = (overrides: Record<string, unknown>) => ({
      id: 'dsp_exec_partial',
      orderId: 'ord_exec_1',
      buyerId: 'usr_b2',
      sellerId: 'usr_s2',
      buyerAlias: 'نور',
      sellerDisplayName: 'أم عمر',
      primaryTitleAr: 'فستان سهرة',
      openedById: 'usr_b2',
      openedByRole: 'buyer',
      reason: 'undisclosed_defect',
      requestedRemedy: 'partial_refund',
      detailsAr: 'عيب بسيط في الحافة.',
      evidence: [],
      disputedAmountAgorot: 10000,
      holdId: 'dhl_exec_1',
      holdActive: true,
      status: 'decided',
      responseDueAt: '2026-12-03T10:00:00.000Z',
      isResponseOverdue: false,
      respondedAt: '2026-12-01T14:00:00.000Z',
      decidedRemedy: 'partial_refund',
      decidedRefundAgorot: 4550,
      decisionSummaryAr: 'تقرر استرداد جزئي للمشتري.',
      decidedAt: '2026-12-02T10:00:00.000Z',
      refundProcessingStatus: 'pending_cash_refund',
      appealCount: 0,
      canAppeal: true,
      appealedById: null,
      appealReasonAr: null,
      appealedAt: null,
      appealDecisionAr: null,
      appealDecidedAt: null,
      holdReleasedAt: null,
      responseCount: 1,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-02T10:00:00.000Z',
      ...overrides,
    });

    const partialDispute = makeDispute({});
    const fullDispute = makeDispute({
      id: 'dsp_exec_full',
      orderId: 'ord_exec_2',
      primaryTitleAr: 'عباءة مطرزة',
      decidedRemedy: 'full_refund',
      decidedRefundAgorot: 9000,
      disputedAmountAgorot: 9000,
      decisionSummaryAr: 'تقرر استرداد كامل للمشتري.',
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.startsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            staffReceipts,
            user: {
              id: 'usr_admin',
              aliasName: 'مشرف جنين',
              area: 'جنين',
              role: 'admin',
              phoneMasked: '+9705***000',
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

      if (url === '/api/disputes/orders' || url.startsWith('/api/disputes?')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }

      if (url.startsWith('/api/admin/disputes') && method === 'GET') {
        return new Response(JSON.stringify({ items: [partialDispute, fullDispute] }), { status: 200 });
      }

      if (url === '/api/disputes/dsp_exec_partial') {
        return new Response(
          JSON.stringify({
            dispute: partialDispute,
            order: {
              id: 'ord_exec_1',
              sellerChannel: 'merchant',
              serviceMode: 'self',
              fulfillmentMethod: 'shop_pickup',
              status: 'completed',
              paymentStatus: 'collected',
              custodyStatus: 'handed_over',
              subtotalAgorot: 10000,
              deliveryFeeAgorot: 0,
              returnPolicyCode: 'merchant_48h_fit',
              returnWindowHours: 48,
              isDisputed: true,
              handedOverAt: '2026-12-01T10:00:00.000Z',
              items: [],
            },
            activeHold: { id: 'dhl_exec_1', amountAgorot: 9500, status: 'active', openedAt: '2026-12-01T10:00:00.000Z' },
            responses: [],
          }),
          { status: 200 },
        );
      }

      if (url === '/api/disputes/dsp_exec_full') {
        return new Response(
          JSON.stringify({
            dispute: fullDispute,
            order: {
              id: 'ord_exec_2',
              sellerChannel: 'individual',
              serviceMode: 'self',
              fulfillmentMethod: 'shop_pickup',
              status: 'completed',
              paymentStatus: 'collected',
              custodyStatus: 'handed_over',
              subtotalAgorot: 9000,
              deliveryFeeAgorot: 0,
              returnPolicyCode: 'individual_discretion',
              returnWindowHours: 24,
              isDisputed: true,
              handedOverAt: '2026-12-01T10:00:00.000Z',
              items: [],
            },
            activeHold: { id: 'dhl_exec_2', amountAgorot: 8550, status: 'active', openedAt: '2026-12-01T10:00:00.000Z' },
            responses: [],
          }),
          { status: 200 },
        );
      }

      if (url === '/api/admin/orders/ord_exec_1/partial-refund' && method === 'POST') {
        return new Response(
          JSON.stringify({
            ok: true,
            orderId: 'ord_exec_1',
            receiptRef: 'REF-PARTIAL-001',
            paymentStatus: 'partially_refunded',
            refundedAgorot: 4550,
            principalReversedAgorot: 4550,
            deliveryRefundAgorot: 0,
            commissionReversedAgorot: 228,
            remainingRefundableAgorot: 5450,
          }),
          { status: 200 },
        );
      }

      if (url === '/api/admin/orders/ord_exec_2/full-refund' && method === 'POST') {
        return new Response(
          JSON.stringify({
            ok: true,
            orderId: 'ord_exec_2',
            receiptRef: 'REF-FULL-002',
            paymentStatus: 'refunded',
            refundedAgorot: 9000,
            principalReversedAgorot: 9000,
            deliveryRefundAgorot: 0,
            commissionReversedAgorot: 450,
            remainingRefundableAgorot: 0,
          }),
          { status: 200 },
        );
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    renderDisputesPage();

    fireEvent.click(await screen.findByRole('tab', { name: /قضايا الإدارة/ }));

    if (staffReceipts) {
      for (const [order, kind, value] of [['ord_exec_1', 'partial', '45.50'], ['ord_exec_2', 'full', '90']] as const) {
        if (kind === 'full') fireEvent.click(screen.getByRole('button', { name: /عباءة مطرزة/ }));
        const reference = await screen.findByLabelText(/رقم الإيصال/);
        fireEvent.change(reference, { target: { value: order } });
        fireEvent.change(screen.getByLabelText(/المبلغ بالشيكل/), { target: { value } });
        fireEvent.change(screen.getByLabelText('طريقة الدفع'), { target: { value: 'bank' } });
        fireEvent.click(screen.getByLabelText(/سجل البنك/));
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل استرداد النزاع' }));
        await waitFor(() => {
          const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith(order + '/' + kind + '-refund'));
          expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ receiptRef: 'bank:' + order });
        });
      }
      return;
    }

    // Partial refund execution requires explicit cash confirmation + matching amount
    const cashInput = await screen.findByLabelText('تأكيد المبلغ النقدي المصروف بالشيكل');
    const confirmCheckbox = screen.getByLabelText(/أؤكد تسليم المبلغ النقدي للمشتري/);
    const executeBtn = screen.getByRole('button', { name: 'تنفيذ الاسترداد النقدي وفق القرار' });

    // Mismatched amount or unchecked box must not call route
    fireEvent.change(cashInput, { target: { value: '٢٠' } });
    fireEvent.click(confirmCheckbox);
    fireEvent.click(executeBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(/يطابق/);
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes('/partial-refund')),
    ).toBe(false);

    // Matching Arabic-Indic amount executes partial refund route
    fireEvent.change(cashInput, { target: { value: '٤٥٫٥' } });
    fireEvent.click(executeBtn);

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([u, i]) => String(u) === '/api/admin/orders/ord_exec_1/partial-refund' && i?.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        principalAgorot: 4550,
        actualRefundedAgorot: 4550,
        releaseDisputeHold: true,
      });
    });
    expect(await screen.findByRole('status')).toHaveTextContent(/REF-PARTIAL-001/);

    // Switch to full refund dispute
    fireEvent.click(screen.getByRole('button', { name: /عباءة مطرزة/ }));
    const fullCashInput = await screen.findByLabelText('تأكيد المبلغ النقدي المصروف بالشيكل');
    const fullConfirmCheckbox = screen.getByLabelText(/أؤكد تسليم المبلغ النقدي للمشتري/);
    fireEvent.change(fullCashInput, { target: { value: '٩٠' } });
    fireEvent.click(fullConfirmCheckbox);
    fireEvent.click(screen.getByRole('button', { name: 'تنفيذ الاسترداد النقدي وفق القرار' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([u, i]) => String(u) === '/api/admin/orders/ord_exec_2/full-refund' && i?.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        actualRefundedAgorot: 9000,
      });
    });
    expect(await screen.findByRole('status')).toHaveTextContent(/REF-FULL-002/);
  });
});
