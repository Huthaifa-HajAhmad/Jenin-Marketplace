// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DonationsPage } from '../../src/web/pages/DonationsPage';

function renderDonationsPage(initialPath = '/donations') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <DonationsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const VERIFIED_USER = {
  id: 'usr_1',
  aliasName: 'سلمى',
  area: 'جنين',
  role: 'user',
  phoneMasked: '+9705***111',
  phoneVerified: true,
  isAdultConfirmed: true,
  isApprovedMerchant: false,
  merchantApplicationStatus: 'none',
  shopName: null,
  isFlagged: false,
};

const SAMPLE_DISCOVERY_ITEM = {
  id: 'lst_don_1',
  category: 'jackets',
  titleAr: 'معطف شتوي دافئ للتبرع',
  descriptionAr: 'معطف نظيف ومرتب بحالة ممتازة',
  brand: null,
  colorAr: 'كحلي',
  sizeLabel: 'L',
  sizeType: 'letter',
  condition: 'excellent',
  noKnownDefects: true,
  defects: [],
  defectDetails: null,
  measurements: { chestWidthCm: 54, lengthCm: 68 },
  fulfillmentOptions: ['shop_pickup', 'courier_delivery'],
  area: 'جنين',
  itemPriceAgorot: 0,
  platformCommissionAgorot: 0,
  quotedDeliveryFeeAgorot: 2000,
  donorAlias: 'أم خالد',
  isOwnListing: false,
  expiresAt: '2026-12-30T10:00:00.000Z',
  createdAt: '2026-12-01T10:00:00.000Z',
  photos: [],
  myRequest: null,
};

describe('DV-05A Arabic RTL DonationsPage UI', () => {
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

    renderDonationsPage();
    expect(await screen.findByText('التبرعات الخاصة')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'سجّل الدخول للمتابعة' })).toHaveAttribute('href', '/auth?return');
  });

  it('loads /donations?listingId=... deep link and submits a private recipient-paid delivery request', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) {
        return new Response(JSON.stringify({ user: VERIFIED_USER }), { status: 200 });
      }
      if (url.startsWith('/api/donations/listings/lst_don_1/requests') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ request: { id: 'dreq_1', status: 'pending' } }),
          { status: 201 },
        );
      }
      if (url.startsWith('/api/donations/listings/lst_don_1')) {
        return new Response(JSON.stringify({ item: SAMPLE_DISCOVERY_ITEM }), { status: 200 });
      }
      if (url.startsWith('/api/donations/listings')) {
        return new Response(JSON.stringify({ items: [SAMPLE_DISCOVERY_ITEM] }), { status: 200 });
      }
      if (url.startsWith('/api/donations/mine')) {
        return new Response(
          JSON.stringify({ myDonationListings: [], myRequests: [] }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderDonationsPage('/donations?listingId=lst_don_1');

    expect(await screen.findByLabelText('نموذج طلب التبرع الخاص')).toBeInTheDocument();
    expect(screen.getByText(/تبرع مجاني/)).toBeInTheDocument();

    const deliveryRadio = screen.getByLabelText(/توصيل على حساب المستلم/);
    fireEvent.click(deliveryRadio);
    fireEvent.change(screen.getByLabelText(/العنوان أو أقرب معلم/), { target: { value: 'قرب البلدية' } });
    fireEvent.change(screen.getByLabelText(/رقم الهاتف للتوصيل/), { target: { value: '0599123456' } });

    fireEvent.click(screen.getByRole('button', { name: 'إرسال طلب تبرع خاص' }));

    await waitFor(() => {
      expect(screen.getByText('تم إرسال طلب التبرع الخاص بنجاح بسرية تامة.')).toBeInTheDocument();
    });

    const postCall = fetchMock.mock.calls.find(
      ([u, opts]) =>
        String(u).includes('/api/donations/listings/lst_don_1/requests') &&
        (opts as RequestInit | undefined)?.method === 'POST',
    );
    expect(postCall).toBeTruthy();
    const sentBody = JSON.parse(String((postCall![1] as RequestInit).body)) as {
      fulfillmentMethod: string;
    };
    expect(sentBody.fulfillmentMethod).toBe('recipient_paid_delivery');
  });

  it('lets a donor privately select a recipient and confirm handover in My Donations tab', async () => {
    let requestStatus: 'pending' | 'selected' | 'completed' = 'pending';

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) {
        return new Response(JSON.stringify({ user: VERIFIED_USER }), { status: 200 });
      }
      if (url.startsWith('/api/donations/listings')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      if (url.startsWith('/api/donations/requests/dreq_9/select') && init?.method === 'POST') {
        requestStatus = 'selected';
        return new Response(
          JSON.stringify({ request: { id: 'dreq_9', status: 'selected' } }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/donations/requests/dreq_9/complete') && init?.method === 'POST') {
        requestStatus = 'completed';
        return new Response(
          JSON.stringify({ request: { id: 'dreq_9', status: 'completed' } }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/donations/mine')) {
        return new Response(
          JSON.stringify({
            myDonationListings: [
              {
                id: 'lst_own_1',
                category: 'jackets',
                titleAr: 'جاكيت أطفال للتبرع',
                sizeLabel: '8Y',
                colorAr: 'أزرق',
                condition: 'excellent',
                area: 'جنين',
                moderationStatus: requestStatus === 'completed' ? 'archived' : 'active',
                fulfillmentOptions: ['shop_pickup'],
                expiresAt: '2026-12-30T10:00:00.000Z',
                createdAt: '2026-12-01T10:00:00.000Z',
                thumbUrl: null,
                reservationState:
                  requestStatus === 'completed'
                    ? 'completed'
                    : requestStatus === 'selected'
                      ? 'reserved'
                      : 'open',
                requests: [
                  {
                    id: 'dreq_9',
                    listingId: 'lst_own_1',
                    requesterAlias: 'أم رامي',
                    requesterArea: 'قباطية',
                    status: requestStatus,
                    fulfillmentMethod: 'shop_pickup',
                    deliveryFeeAgorot: 0,
                    deliveryArea: null,
                    noteAr: 'استلام صباحي من المحل',
                    donorNoteAr: null,
                    handoverNoteAr: null,
                    reservedAt: null,
                    completedAt: null,
                    createdAt: '2026-12-02T10:00:00.000Z',
                  },
                ],
              },
            ],
            myRequests: [],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderDonationsPage();

    fireEvent.click(await screen.findByRole('tab', { name: 'تبرعاتي وطلباتي' }));
    expect(await screen.findByText('جاكيت أطفال للتبرع')).toBeInTheDocument();
    expect(screen.getByText('أم رامي')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'اختيار وحجز سري' }));
    expect(
      await screen.findByText('تم اختيار المستلم وحجز القطعة سرياً بنجاح.'),
    ).toBeInTheDocument();

    const completeBtn = await screen.findByRole('button', { name: 'تأكيد التسليم وإغلاق التبرع' });
    fireEvent.click(completeBtn);
    expect(
      await screen.findByText('تم تأكيد التسليم وإغلاق إعلان التبرع بنجاح.'),
    ).toBeInTheDocument();
  });
});
