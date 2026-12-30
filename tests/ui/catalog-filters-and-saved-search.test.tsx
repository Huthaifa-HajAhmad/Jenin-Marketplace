// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';
import { FavoritesPage } from '../../src/web/pages/FavoritesPage';
import { OTHER_TOWN, TOWNS } from '../../src/web/components/auth/towns';

function selectOptionTexts(combobox: HTMLElement): (string | null)[] {
  const listId = combobox.getAttribute('aria-controls')!;
  return Array.from(document.getElementById(listId)!.querySelectorAll('[role="option"]')).map((o) => o.textContent);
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

const SAMPLE_LISTING = {
  id: 'lst_1',
  sellerChannel: 'personal',
  listingType: 'sale',
  serviceMode: 'self',
  category: 'jackets',
  titleAr: 'جاكيت شتوي',
  descriptionAr: 'وصف',
  brand: null,
  colorAr: 'أسود',
  sizeLabel: 'M',
  sizeType: 'letter',
  condition: 'like_new',
  isSealed: false,
  noKnownDefects: true,
  defects: [],
  defectDetails: null,
  measurements: {},
  priceAgorot: 9000,
  regularPriceAgorot: null,
  discountPct: null,
  isNegotiable: false,
  fulfillmentOptions: ['shop_pickup'],
  area: 'جنين',
  moderationStatus: 'active',
  isInspected: false,
  hasCatalogPhoto: false,
  expiresAt: '2027-02-01T00:00:00.000Z',
  createdAt: '2026-12-17T00:00:00.000Z',
  photos: [],
  seller: {
    id: 'usr_s1',
    displayName: 'أم سارة',
    area: 'جنين',
    sellerChannel: 'personal',
    isVerifiedMerchant: false,
    completedSalesCount: 1,
    activeListingsCount: 1,
  },
};

function renderAt(route: string, ui = <AppRoutes />) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('catalog filters, sort, price validation, empty states, and saved search towns', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('uses a town select with "كل المناطق", TOWNS, and "أخرى" revealing a custom town input', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
      if (url.startsWith('/api/listings?')) return Response.json({ total: 1, items: [SAMPLE_LISTING] });
      return Response.json({}, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/');
    fireEvent.click(await screen.findByRole('button', { name: 'تصفية' }));
    const panel = await screen.findByRole('dialog', { name: 'تصفية' });

    const townSelect = within(panel).getByLabelText('المنطقة');
    const optionLabels = selectOptionTexts(townSelect);
    expect(optionLabels).toEqual(['كل المناطق', ...TOWNS, OTHER_TOWN]);

    fireEvent.change(townSelect, { target: { value: OTHER_TOWN } });
    const customInput = within(panel).getByLabelText('اسم المنطقة');
    fireEvent.change(customInput, { target: { value: 'سيلة الحارثية' } });

    await waitFor(() => {
      const areas = fetchMock.mock.calls
        .map(([u]) => String(u))
        .filter((u) => u.startsWith('/api/listings?'))
        .map((u) => new URL(u, 'http://localhost').searchParams.get('area'));
      expect(areas).toContain('سيلة الحارثية');
      expect(areas).not.toContain(OTHER_TOWN);
    });
  });

  it('separates price sorting from category preference and sends sort param to the server', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
      if (url.startsWith('/api/listings?')) return Response.json({ total: 1, items: [SAMPLE_LISTING] });
      return Response.json({}, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/');
    fireEvent.click(await screen.findByRole('button', { name: 'تصفية' }));
    const panel = await screen.findByRole('dialog', { name: 'تصفية' });

    const sortSelect = within(panel).getByLabelText('الترتيب');
    expect(selectOptionTexts(sortSelect)).toEqual([
      'الأحدث أولاً',
      'السعر: من الأقل',
      'السعر: من الأعلى',
    ]);
    expect(within(panel).getByLabelText('تفضيل تصنيف')).toBeInTheDocument();

    fireEvent.change(sortSelect, { target: { value: 'price_asc' } });
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map(([u]) => String(u));
      expect(calls.some((u) => u.includes('sort=price_asc'))).toBe(true);
    });

    fireEvent.change(sortSelect, { target: { value: 'price_desc' } });
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map(([u]) => String(u));
      expect(calls.some((u) => u.includes('sort=price_desc'))).toBe(true);
    });
  });

  it('blocks impossible min > max price queries and links an Arabic error to both inputs via aria', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
      if (url.startsWith('/api/listings?')) return Response.json({ total: 1, items: [SAMPLE_LISTING] });
      return Response.json({}, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/');
    fireEvent.click(await screen.findByRole('button', { name: 'تصفية' }));
    const panel = await screen.findByRole('dialog', { name: 'تصفية' });

    const minInput = within(panel).getByLabelText(/أقل سعر/);
    const maxInput = within(panel).getByLabelText(/أعلى سعر/);
    fireEvent.change(minInput, { target: { value: '٢٠٠' } });
    fireEvent.change(maxInput, { target: { value: '١٠٠' } });

    const alert = await within(panel).findByRole('alert');
    expect(alert.id).toBeTruthy();
    expect(minInput).toHaveAttribute('aria-invalid', 'true');
    expect(maxInput).toHaveAttribute('aria-invalid', 'true');
    expect(minInput.getAttribute('aria-describedby')).toContain(alert.id);
    expect(maxInput.getAttribute('aria-describedby')).toContain(alert.id);

    await new Promise((r) => setTimeout(r, 50));
    const listingCalls = fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith('/api/listings?'));
    expect(listingCalls.some((u) => u.includes('minPrice=') && u.includes('maxPrice='))).toBe(false);
  });

  function stubCatalog(items: Array<Record<string, unknown>>) {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
      if (url.startsWith('/api/listings?')) return Response.json({ total: items.length, items });
      return Response.json({}, { status: 404 });
    }));
  }

  async function openFilters() {
    fireEvent.click(await screen.findByRole('button', { name: /^تصفية/ }));
    return within(await screen.findByRole('dialog', { name: 'تصفية' }));
  }

  const closeFilters = () => fireEvent.click(screen.getByRole('button', { name: /عرض النتائج/ }));

  it('keeps strict price order even when a category is preferred', async () => {
    stubCatalog([
      { ...SAMPLE_LISTING, id: 'cheap', category: 'shoes', titleAr: 'حذاء رخيص' },
      { ...SAMPLE_LISTING, id: 'dear', category: 'jackets', titleAr: 'جاكيت غالٍ', priceAgorot: 20000 },
    ]);
    renderAt('/');
    const panel = await openFilters();
    fireEvent.change(panel.getByLabelText('تفضيل تصنيف'), { target: { value: 'jackets' } });
    fireEvent.change(panel.getByLabelText('الترتيب'), { target: { value: 'price_asc' } });
    expect(panel.queryByLabelText('تفضيل تصنيف')).not.toBeInTheDocument();
    closeFilters();
    const titles = async () => (await screen.findAllByRole('heading', { level: 2 })).map((h) => h.textContent);
    expect(await titles()).toEqual(['حذاء رخيص', 'جاكيت غالٍ']);
  });

  it('replaces old results with the reason when the price range is impossible', async () => {
    stubCatalog([SAMPLE_LISTING]);
    renderAt('/');
    expect(await screen.findByText('جاكيت شتوي')).toBeInTheDocument();
    const panel = await openFilters();
    fireEvent.change(panel.getByLabelText(/أقل سعر/), { target: { value: '200' } });
    fireEvent.change(panel.getByLabelText(/أعلى سعر/), { target: { value: '100' } });
    closeFilters();
    expect(await screen.findByRole('button', { name: 'مسح التصفية' })).toBeInTheDocument();
    expect(screen.queryByText('جاكيت شتوي')).not.toBeInTheDocument();
  });

  it('forgets "other town" when the filters are cleared from outside the panel', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
      return url.includes('area=') ? Response.json({ total: 0, items: [] }) : Response.json({ total: 1, items: [SAMPLE_LISTING] });
    }));
    renderAt('/');
    let panel = await openFilters();
    fireEvent.change(panel.getByLabelText('المنطقة'), { target: { value: OTHER_TOWN } });
    fireEvent.change(panel.getByLabelText('اسم المنطقة'), { target: { value: 'جبع' } });
    closeFilters();
    fireEvent.click(await screen.findByRole('button', { name: 'مسح البحث والتصفية' }));
    panel = await openFilters();
    expect(panel.getByLabelText('المنطقة')).toHaveValue('');
  });

  it('shows the empty-market state when only channel tab or sort changes on an empty market', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
        if (url.startsWith('/api/listings?')) return Response.json({ total: 0, items: [] });
        return Response.json({}, { status: 404 });
      }),
    );

    renderAt('/');
    expect(await screen.findByText('لا توجد قطع معروضة حالياً')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'أفراد' }));
    expect(await screen.findByText('لا توجد قطع معروضة حالياً')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'مسح البحث والتصفية' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'محلات' }));
    expect(await screen.findByText('لا توجد قطع معروضة حالياً')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'مسح البحث والتصفية' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'تصفية' }));
    const panel = await screen.findByRole('dialog', { name: 'تصفية' });
    fireEvent.change(within(panel).getByLabelText('الترتيب'), { target: { value: 'price_asc' } });
    fireEvent.click(within(panel).getByRole('button', { name: /عرض النتائج/ }));

    expect(await screen.findByText('لا توجد قطع معروضة حالياً')).toBeInTheDocument();
    expect(screen.queryByText('لا توجد قطع مطابقة')).not.toBeInTheDocument();
  });

  it('offers "مسح البحث والتصفية" when clearing the channel tab would reveal items', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
        if (url.startsWith('/api/listings?') && url.includes('sellerChannel=merchant')) {
          return Response.json({ total: 0, items: [] });
        }
        if (url.startsWith('/api/listings?')) {
          return Response.json({ total: 1, items: [SAMPLE_LISTING] });
        }
        return Response.json({}, { status: 404 });
      }),
    );

    renderAt('/');
    expect(await screen.findByText('جاكيت شتوي')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'محلات' }));
    expect(await screen.findByText('لا توجد قطع مطابقة')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'مسح البحث والتصفية' })).toBeInTheDocument();
  });

  it('uses a town select with "أخرى" in SavedSearchForm and still displays custom towns in SavedSearchList', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) return Response.json({ user: VERIFIED_USER });
      if (url.startsWith('/api/notifications/preferences')) {
        return Response.json({
          preferences: {
            ordersEnabled: true,
            messagesEnabled: true,
            payoutsEnabled: true,
            disputesEnabled: true,
            discoveryEnabled: true,
            donationsEnabled: true,
            quietHoursEnabled: false,
            quietStartMinutes: 1320,
            quietEndMinutes: 420,
            lockScreenPrivateMode: true,
            digestMode: 'instant',
          },
        });
      }
      if (url.startsWith('/api/notifications')) return Response.json({ items: [], unreadCount: 0, deferredCount: 0 });
      if (url === '/api/saved-searches' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { area?: string };
        return Response.json(
          {
            savedSearch: {
              id: 'ss_new',
              labelAr: 'بحث جديد',
              queryText: null,
              category: null,
              sellerChannel: null,
              condition: null,
              area: body.area ?? null,
              sizeLabel: null,
              minPriceAgorot: null,
              maxPriceAgorot: null,
              inspectedOnly: false,
              negotiableOnly: false,
              isActive: true,
              lastCheckedAt: '2026-12-10T10:00:00.000Z',
              createdAt: '2026-12-10T10:00:00.000Z',
              newMatchesCount: 0,
              recentMatches: [],
            },
          },
          { status: 201 },
        );
      }
      if (url.startsWith('/api/saved-searches')) {
        return Response.json({
          items: [
            {
              id: 'ss_existing',
              labelAr: 'جاكيتات',
              queryText: 'جاكيت',
              category: null,
              sellerChannel: null,
              condition: null,
              area: 'سيلة الحارثية',
              sizeLabel: null,
              minPriceAgorot: null,
              maxPriceAgorot: null,
              inspectedOnly: false,
              negotiableOnly: false,
              isActive: true,
              lastCheckedAt: '2026-12-10T10:00:00.000Z',
              createdAt: '2026-12-10T10:00:00.000Z',
              newMatchesCount: 0,
              recentMatches: [],
            },
          ],
        });
      }
      if (url.startsWith('/api/favorites')) return Response.json({ items: [] });
      return Response.json({}, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/favorites', <FavoritesPage />);
    expect(await screen.findByText('المنطقة: سيلة الحارثية')).toBeInTheDocument();

    const townSelect = screen.getByLabelText('المنطقة');
    expect(selectOptionTexts(townSelect)).toEqual(['كل المناطق', ...TOWNS, OTHER_TOWN]);

    fireEvent.change(townSelect, { target: { value: OTHER_TOWN } });
    // "Other" without a name must not become an alert for every town.
    fireEvent.click(screen.getByRole('button', { name: 'حفظ البحث للتنبيهات' }));
    expect(await screen.findByText('اكتب اسم المنطقة أو اختر كل المناطق.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'POST')).toBe(false);

    fireEvent.change(screen.getByLabelText('اسم المنطقة'), { target: { value: 'دير أبو ضعيف' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ البحث للتنبيهات' }));

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find(([u, i]) => String(u) === '/api/saved-searches' && i?.method === 'POST');
      expect(postCall).toBeDefined();
      expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({ area: 'دير أبو ضعيف' });
    });
  });
});
