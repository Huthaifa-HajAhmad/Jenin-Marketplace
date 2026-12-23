// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';

const BUYER = {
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

function listing(id: string, titleAr: string) {
  return {
    id,
    sellerChannel: 'personal',
    listingType: 'sale',
    serviceMode: 'self',
    category: 'jackets',
    titleAr,
    descriptionAr: 'وصف القطعة',
    brand: null,
    colorAr: 'أزرق',
    sizeLabel: 'M',
    sizeType: 'letter',
    condition: 'like_new',
    isSealed: false,
    noKnownDefects: true,
    defects: [],
    defectDetails: null,
    measurements: {},
    priceAgorot: 9500,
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
      id: 'usr_seller',
      displayName: 'أم سارة',
      area: 'جنين',
      sellerChannel: 'personal',
      isVerifiedMerchant: false,
      completedSalesCount: 2,
      activeListingsCount: 2,
    },
  };
}

const HANG = () => new Promise<Response>(() => {}) as unknown as Response;

function stubTransitions() {
  const start = vi.fn((update: () => void) => {
    update();
    return { finished: Promise.resolve(), ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), skipTransition: () => {} };
  });
  Object.defineProperty(document, 'startViewTransition', { value: start, configurable: true });
  return start;
}

const ITEMS = [listing('lst_a', 'جاكيت جينز'), listing('lst_b', 'معطف شتوي')];

function stubApi(user: typeof BUYER | null, onRequest?: (url: string, method: string) => Response | undefined) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const custom = onRequest?.(url, method);
    if (custom) return custom;
    if (url.startsWith('/api/auth/me')) return Response.json({ user });
    if (url.startsWith('/api/nav-counts')) return Response.json({ cart: 0, notifications: 0, messages: 0, admin: 0 });
    if (url.startsWith('/api/listings?')) return Response.json({ total: ITEMS.length, items: ITEMS });
    if (url === '/api/favorites' && method === 'GET') {
      return Response.json({ items: [{ listingId: 'lst_b', titleAr: 'معطف شتوي', thumbUrl: null }] });
    }
    return Response.json({}, { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderAt(route: string, staleTime = 0) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function enabledHeart(name: string) {
  const heart = await screen.findByRole('button', { name });
  await waitFor(() => expect(heart).toBeEnabled());
  return heart;
}

function calledUrls(fetchMock: ReturnType<typeof stubApi>) {
  return fetchMock.mock.calls.map(([url, init]) => `${(init as RequestInit | undefined)?.method ?? 'GET'} ${String(url)}`);
}

describe('store touches on the browse grid', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'startViewTransition');
  });

  it('shows no favourite hearts to guests', async () => {
    stubApi(null);
    renderAt('/');
    expect(await screen.findByText('جاكيت جينز')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /المفضلة/ })).not.toBeInTheDocument();
  });

  it('marks saved cards from one favourites request, not one request per card', async () => {
    const fetchMock = stubApi(BUYER);
    renderAt('/');
    const saved = await screen.findByRole('button', { name: 'إزالة معطف شتوي من المفضلة' });
    expect(saved).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'إضافة جاكيت جينز للمفضلة' })).toHaveAttribute('aria-pressed', 'false');

    const urls = calledUrls(fetchMock);
    expect(urls.filter((u) => u === 'GET /api/favorites')).toHaveLength(1);
    expect(urls.some((u) => u.includes('/status'))).toBe(false);
  });

  it('saves a card to favourites from its heart without opening the item', async () => {
    const fetchMock = stubApi(BUYER, (url, method) =>
      url === '/api/favorites/lst_a' && method === 'POST' ? Response.json({ isFavorited: true }, { status: 201 }) : undefined,
    );
    renderAt('/');
    fireEvent.click(await enabledHeart('إضافة جاكيت جينز للمفضلة'));

    await waitFor(() => expect(calledUrls(fetchMock)).toContain('POST /api/favorites/lst_a'));
    expect(screen.getByText('جاكيت جينز')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'جاكيت جينز' })).not.toBeInTheDocument();
  });

  it('opens an item inside a view transition and shows it at once from the loaded card', async () => {
    const startViewTransition = stubTransitions();
    // The item request never answers, so the heading can only come from the card's data.
    stubApi(null, (url) => (url.startsWith('/api/listings/lst_a') ? HANG() : undefined));
    renderAt('/');

    fireEvent.click(await screen.findByRole('link', { name: /جاكيت جينز/ }));

    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('heading', { level: 1, name: 'جاكيت جينز' })).toBeInTheDocument();
  });

  it('sends a verified phone that has not confirmed the age requirement back to finish onboarding', async () => {
    stubApi({ ...BUYER, isAdultConfirmed: false });
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'عرّفنا بك' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /المفضلة/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'رجوع للتصفح' })).not.toBeInTheDocument();
  });

  it('keeps hearts disabled until the favourites list has arrived', async () => {
    stubApi(BUYER, (url, method) => (url === '/api/favorites' && method === 'GET' ? HANG() : undefined));
    renderAt('/');
    expect(await screen.findByRole('button', { name: 'إضافة جاكيت جينز للمفضلة' })).toBeDisabled();
  });

  it('removes a saved card from favourites', async () => {
    const fetchMock = stubApi(BUYER, (url, method) =>
      url === '/api/favorites/lst_b' && method === 'DELETE' ? Response.json({ isFavorited: false }) : undefined,
    );
    renderAt('/');
    fireEvent.click(await screen.findByRole('button', { name: 'إزالة معطف شتوي من المفضلة' }));
    await waitFor(() => expect(calledUrls(fetchMock)).toContain('DELETE /api/favorites/lst_b'));
  });

  it('says why a save failed', async () => {
    stubApi(BUYER, (url, method) =>
      url === '/api/favorites/lst_a' && method === 'POST' ? Response.json({ error: 'تعذّر حفظ القطعة' }, { status: 403 }) : undefined,
    );
    renderAt('/');
    fireEvent.click(await enabledHeart('إضافة جاكيت جينز للمفضلة'));
    expect(await screen.findByRole('alert')).toHaveTextContent('تعذّر حفظ القطعة');
  });

  it('leaves Ctrl-click to the browser instead of animating', async () => {
    const startViewTransition = stubTransitions();
    stubApi(null);
    renderAt('/');
    fireEvent.click(await screen.findByRole('link', { name: /جاكيت جينز/ }), { ctrlKey: true });
    expect(startViewTransition).not.toHaveBeenCalled();
  });

  it('opens the item without animation in Safari, where the animation can crash the page', async () => {
    const startViewTransition = stubTransitions();
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1',
    );
    stubApi(null, (url) => (url.startsWith('/api/listings/lst_a') ? HANG() : undefined));
    renderAt('/');
    fireEvent.click(await screen.findByRole('link', { name: /جاكيت جينز/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'جاكيت جينز' })).toBeInTheDocument();
    expect(startViewTransition).not.toHaveBeenCalled();
  });

  it('opens the item without animation for visitors who asked for reduced motion', async () => {
    const startViewTransition = stubTransitions();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
    stubApi(null, (url) => (url.startsWith('/api/listings/lst_a') ? HANG() : undefined));
    renderAt('/');
    fireEvent.click(await screen.findByRole('link', { name: /جاكيت جينز/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'جاكيت جينز' })).toBeInTheDocument();
    expect(startViewTransition).not.toHaveBeenCalled();
  });

  it('still refreshes the item after showing it from older catalog data', async () => {
    const fetchMock = stubApi(null);
    // Pages that trust cached data for a minute must not take the card's copy as fresh.
    renderAt('/', 60_000);
    fireEvent.click(await screen.findByRole('link', { name: /جاكيت جينز/ }));
    await waitFor(() => expect(calledUrls(fetchMock).some((u) => u.startsWith('GET /api/listings/lst_a'))).toBe(true));
  });
});
