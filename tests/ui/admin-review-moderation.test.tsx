// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewModerationSection } from '../../src/web/components/admin/ReviewModerationSection';

const makeClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Admin ReviewModerationSection', () => {
  it('lets staff search buyers by name or phone, pick a result to view their private record, and resolve challenges', async () => {
    let resolvePending!: (response: Response) => void;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/admin/buyers/search?q=')) {
        return Response.json({
          items: [
            { id: 'usr_buyer_2', aliasName: 'سارة', area: 'جنين', phoneMasked: '+9705***444' },
          ],
        });
      }
      if (url === '/api/reviews/buyer/usr_buyer_2/private') {
        return Response.json({
          buyer: { id: 'usr_buyer_2', aliasName: 'سارة', area: 'جنين' },
          documentedReliability: {
            totalReviews: 1,
            reliablePickupCount: 1,
            punctualCommunicationCount: 0,
            latePickupCount: 0,
            unjustifiedRefusalCount: 0,
            justifiedReturnCount: 0,
            penalizedIncidentCount: 0,
            records: [],
          },
          subjectiveFeedback: [],
        });
      }
      if (url === '/api/admin/reviews/challenges' && !init?.method) {
        return Response.json({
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
        });
      }
      if (url === '/api/admin/reviews/challenges/rchl_pending/resolve' && init?.method === 'POST') {
        return new Promise<Response>((resolve) => {
          resolvePending = resolve;
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter>
          <ReviewModerationSection userId="usr_admin" />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const search = screen.getByLabelText('بحث عن مشتري بالاسم أو الهاتف');
    fireEvent.change(search, { target: { value: 'سا' } });
    fireEvent.change(search, { target: { value: 'سار' } });
    fireEvent.change(search, { target: { value: 'سارة' } });

    const pick = await screen.findByRole('button', { name: /سارة.*جنين/ });
    // Fast typing sends one request, not one for every letter.
    expect(fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/admin/buyers/search'))).toHaveLength(1);
    fireEvent.click(pick);
    expect(await screen.findByText(/السجل الداخلي للمشتري: سارة/)).toBeInTheDocument();

    const keepBtn = await screen.findByRole('button', { name: 'إبقاء التقييم' });
    const redactBtn = screen.getByRole('button', { name: 'حجب التعليق فقط' });
    const removeBtn = screen.getByRole('button', { name: 'إزالة التقييم' });
    fireEvent.click(keepBtn);
    await waitFor(() => {
      expect(keepBtn).toBeDisabled();
      expect(redactBtn).toBeDisabled();
      expect(removeBtn).toBeDisabled();
    });

    resolvePending(Response.json({ challenge: { id: 'rchl_pending', status: 'dismissed' } }));
    expect(await screen.findByText('تم حفظ قرار المراجعة الإدارية للاعتراض.')).toBeInTheDocument();
  });
});
