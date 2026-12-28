// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FavoriteButton } from '../../src/web/components/FavoriteButton';
import { FavoritesPage } from '../../src/web/pages/FavoritesPage';
import { NotificationsPage } from '../../src/web/pages/NotificationsPage';

function renderWithRouter(ui: React.ReactElement, initialEntry = '/notifications') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const VERIFIED_USER = {
  id: 'usr_buyer',
  aliasName: 'سلمى',
  area: 'جنين',
  role: 'user',
  phoneMasked: '+9705***222',
  phoneVerified: true,
  isAdultConfirmed: true,
  isApprovedMerchant: false,
  merchantApplicationStatus: 'none',
  shopName: null,
  isFlagged: false,
};

const DEFAULT_PREFS = {
  ordersEnabled: true,
  messagesEnabled: true,
  payoutsEnabled: true,
  disputesEnabled: true,
  discoveryEnabled: true,
  donationsEnabled: true,
  securityEnabled: true,
  quietHoursEnabled: false,
  quietStartMinutes: 1320,
  quietEndMinutes: 420,
  lockScreenPrivateMode: true,
  digestMode: 'instant',
};

describe('DV-05B Arabic RTL NotificationsPage & FavoriteButton UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows phone verification gate for unverified visitors on /notifications', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).startsWith('/api/auth/me')) {
          return new Response(JSON.stringify({ user: null }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderWithRouter(<NotificationsPage />, '/notifications');
    expect(await screen.findByText('الإشعارات')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'سجّل الدخول للمتابعة' })).toHaveAttribute('href', '/auth?return');
  });

  it('prefills saved search query from /favorites?q=... and creates a saved search', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) {
        return new Response(JSON.stringify({ user: VERIFIED_USER }), { status: 200 });
      }
      if (url.startsWith('/api/notifications/preferences')) {
        return new Response(JSON.stringify({ preferences: DEFAULT_PREFS }), { status: 200 });
      }
      if (url.startsWith('/api/notifications')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'ntf_1',
                category: 'discovery',
                eventType: 'favorite_price_drop',
                entityType: 'listing',
                entityId: 'lst_1',
                titleAr: 'انخفاض سعر قطعة في مفضلتك',
                bodyAr: 'انخفض سعر جاكيت شتوي إلى ₪80',
                lockScreenTitleAr: 'سوق جنين للملابس',
                lockScreenBodyAr: 'تحديث جديد على عناصر المتابعة والبحث',
                actionPath: '/items/lst_1',
                deliveryStatus: 'delivered',
                deliverAfterAt: null,
                deliveredAt: '2026-12-10T10:00:00.000Z',
                readAt: null,
                createdAt: '2026-12-10T10:00:00.000Z',
              },
            ],
            unreadCount: 1,
            deferredCount: 0,
          }),
          { status: 200 },
        );
      }
      if (url === '/api/saved-searches' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            savedSearch: {
              id: 'ss_1',
              labelAr: 'جاكيت شتوي',
              queryText: 'جاكيت شتوي',
              category: null,
              area: null,
              maxPriceAgorot: null,
              isActive: true,
              newMatchesCount: 0,
              recentMatches: [],
              createdAt: '2026-12-10T10:05:00.000Z',
            },
          }),
          { status: 201 },
        );
      }
      if (url.startsWith('/api/saved-searches')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      if (url.startsWith('/api/favorites')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithRouter(<FavoritesPage />, '/favorites?q=%D8%AC%D8%A7%D9%83%D9%8A%D8%AA%20%D8%B4%D8%AA%D9%88%D9%8A');

    const queryInput = (await screen.findByLabelText('كلمات البحث')) as HTMLInputElement;
    expect(queryInput.value).toBe('جاكيت شتوي');

    fireEvent.click(screen.getByRole('button', { name: 'حفظ البحث للتنبيهات' }));
    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find(
        ([u, i]) => String(u) === '/api/saved-searches' && i?.method === 'POST',
      );
      expect(postCall).toBeDefined();
    });
  });

  it('toggles FavoriteButton state via POST and DELETE /api/favorites/:listingId', async () => {
    let favorited = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/favorites/lst_sale_1/status') {
        return new Response(JSON.stringify({ isFavorited: favorited }), { status: 200 });
      }
      if (url === '/api/favorites/lst_sale_1' && init?.method === 'POST') {
        favorited = true;
        return new Response(JSON.stringify({ isFavorited: true }), { status: 201 });
      }
      if (url === '/api/favorites/lst_sale_1' && init?.method === 'DELETE') {
        favorited = false;
        return new Response(JSON.stringify({ isFavorited: false }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithRouter(<FavoriteButton listingId="lst_sale_1" />, '/items/lst_sale_1');

    const btn = await screen.findByRole('button', { name: /إضافة للمفضلة/ });
    expect(btn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(btn);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /في المفضلة/ })).toHaveAttribute('aria-pressed', 'true');
    });

    fireEvent.click(screen.getByRole('button', { name: /في المفضلة/ }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /إضافة للمفضلة/ })).toHaveAttribute('aria-pressed', 'false');
    });
  });
});
