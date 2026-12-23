// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';

const BUYER = {
  id: 'usr_buyer', aliasName: 'سلمى', area: 'جنين', role: 'user', phoneMasked: '+9705***222', phoneVerified: true,
  isAdultConfirmed: true, isApprovedMerchant: false, merchantApplicationStatus: 'none', shopName: null, isFlagged: false,
};
const SELLER = {
  id: 'usr_seller', displayName: 'أم سارة', area: 'جنين', sellerChannel: 'personal', isVerifiedMerchant: false,
  completedSalesCount: 2, activeListingsCount: 2,
};
const photo = (id: string) => ({ id, displayUrl: `/uploads/${id}-display.webp`, thumbUrl: `/uploads/${id}-thumb.webp`, width: 600, height: 720, sortOrder: 0 });
const variant = (id: string, sizeLabel: string, availableStock = 1) => ({
  id, sizeLabel, colorAr: 'أزرق', physicalStock: 1, variantPriceAgorot: null, isInspected: false, availableStock, activeReservedQty: 0, isInspectionReserved: false,
});
const LISTING = {
  id: 'lst_a', sellerChannel: 'personal', listingType: 'sale', serviceMode: 'self', category: 'jackets', titleAr: 'جاكيت جينز',
  descriptionAr: 'وصف القطعة', brand: null, colorAr: 'أزرق', sizeLabel: 'M', sizeType: 'letter', condition: 'like_new', isSealed: false,
  noKnownDefects: true, defects: [], defectDetails: null, measurements: {}, priceAgorot: 9500, regularPriceAgorot: null, discountPct: null,
  isNegotiable: true, fulfillmentOptions: ['shop_pickup', 'courier_delivery'], area: 'جنين', moderationStatus: 'active', isInspected: false,
  hasCatalogPhoto: false, expiresAt: '2027-02-01T00:00:00.000Z', createdAt: '2026-12-17T00:00:00.000Z',
  photos: [photo('p1'), photo('p2')], variants: [variant('var_m', 'M')], seller: SELLER,
};
const cartItem = (id: string, unitPriceAgorot: number) => ({
  cartItemId: `crt_${id}`, listingId: 'lst_a', variantId: `var_${id}`, titleAr: `قطعة ${id}`, sizeLabel: 'M', colorAr: 'أزرق',
  quantity: 1, unitPriceAgorot, availableStock: 1, offerId: null, thumbUrl: `/uploads/${id}-thumb.webp`,
});
const cartGroup = (id: string, sellerChannel: string, price: number) => ({
  sellerId: `usr_${id}`, sellerDisplayName: `بائع ${id}`, sellerChannel, serviceMode: 'self', items: [cartItem(id, price)],
});
const FAVORITE = {
  listingId: 'lst_a', titleAr: 'جاكيت محفوظ', category: 'jackets', area: 'جنين', sizeLabel: 'M', currentPriceAgorot: 8000,
  lastSeenPriceAgorot: 10000, hasPriceDrop: true, priceDropAgorot: 2000, priceDropPct: 20, thumbUrl: '/uploads/p1-thumb.webp', createdAt: '2026-12-10T10:00:00.000Z',
};

type Answer = (url: string, method: string) => unknown;

function stubApi(answer: Answer = () => undefined, user: typeof BUYER | null = BUYER) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const custom = answer(url, init?.method ?? 'GET');
    if (custom instanceof Response) return custom;
    if (custom !== undefined) return Response.json(custom);
    if (url.startsWith('/api/auth/me')) return Response.json({ user });
    if (url.startsWith('/api/nav-counts')) return Response.json({ cart: 0, notifications: 0, messages: 0, admin: 0 });
    if (url.startsWith('/api/listings?')) return Response.json({ total: 1, items: [LISTING] });
    if (url === '/api/listings/lst_a') return Response.json({ listing: LISTING });
    if (url === '/api/cart') return Response.json({ groups: [], defaultParcelDeliveryFeeAgorot: 2000 });
    if (/^\/api\/(favorites|orders\/buyer|inspections\/mine|offers\/mine|saved-searches|threads)(\?|$)/.test(url)) return Response.json({ items: [] });
    if (url.startsWith('/api/notifications?') || url === '/api/notifications') return Response.json({ items: [], unreadCount: 0, deferredCount: 0 });
    return Response.json({}, { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Shows the current address and offers a Back button, like the browser does. */
function Browser() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="address">{pathname + decodeURIComponent(search)}</output>
      <button type="button" onClick={() => navigate(-1)}>browser back</button>
    </>
  );
}

function renderAt(route: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}><Browser /><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
}
const address = () => screen.getByTestId('address').textContent;
const category = (name: string) => within(screen.getByRole('group', { name: 'التصنيفات' })).getByRole('button', { name });

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('browse remembers what the buyer chose', () => {
  it('keeps the category in the address and after opening an item and going back', async () => {
    stubApi();
    renderAt('/');
    await screen.findByText('جاكيت جينز');
    fireEvent.click(category('جاكيتات ومعاطف'));
    await waitFor(() => expect(address()).toBe('/?category=jackets'));
    fireEvent.click(await screen.findByRole('link', { name: /جاكيت جينز/ }));
    await screen.findByRole('heading', { level: 1, name: 'جاكيت جينز' });
    fireEvent.click(screen.getByRole('button', { name: 'browser back' }));
    await screen.findByRole('group', { name: 'التصنيفات' });
    expect(category('جاكيتات ومعاطف')).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens a shared link with its search and filters applied', async () => {
    const fetchMock = stubApi();
    renderAt('/?q=جاكيت&category=jackets&sort=price_asc');
    expect(await screen.findByRole('searchbox')).toHaveValue('جاكيت');
    await waitFor(() => {
      const call = fetchMock.mock.calls.map(([u]) => String(u)).find((u) => u.startsWith('/api/listings?')) ?? '';
      const sent = new URLSearchParams(call.split('?')[1]);
      expect([sent.get('q'), sent.get('category'), sent.get('sort')]).toEqual(['جاكيت', 'jackets', 'price_asc']);
    });
  });

  it('starts fresh when the logo is pressed, and restores the filters on Back', async () => {
    stubApi();
    renderAt('/?category=jackets');
    await screen.findByText('جاكيت جينز');
    fireEvent.click(screen.getByRole('link', { name: 'سوق جنين' }));
    await waitFor(() => expect(category('كل التصنيفات')).toHaveAttribute('aria-pressed', 'true'));
    expect(address()).toBe('/');
    fireEvent.click(screen.getByRole('button', { name: 'browser back' }));
    await waitFor(() => expect(category('جاكيتات ومعاطف')).toHaveAttribute('aria-pressed', 'true'));
    expect(address()).toBe('/?category=jackets');
  });
});

describe('product page', () => {
  it('turns the buy button into a link to the cart once the item is in it', async () => {
    let inCart = false;
    stubApi((url, method) => {
      if (url === '/api/cart/items' && method === 'POST') {
        inCart = true;
        return { cartItemId: 'crt_m' };
      }
      return url === '/api/cart' && inCart ? { groups: [cartGroup('m', 'personal', 9500)] } : undefined;
    });
    renderAt('/items/lst_a');
    fireEvent.click(await screen.findByRole('button', { name: /أضف إلى السلة/ }));
    const link = await screen.findByRole('link', { name: 'عرض السلة' });
    expect(link).toHaveAttribute('href', '/cart');
    expect(link).toHaveFocus();
    expect(screen.queryByRole('button', { name: /أضف إلى السلة/ })).not.toBeInTheDocument();
  });

  it('shows why adding failed right beside the button', async () => {
    stubApi((url) => (url === '/api/cart/items' ? Response.json({ error: 'الكمية غير متوفرة' }, { status: 409 }) : undefined));
    renderAt('/items/lst_a');
    const button = await screen.findByRole('button', { name: /أضف إلى السلة/ });
    fireEvent.click(button);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('الكمية غير متوفرة');
    expect(alert.closest('[data-slot="sticky-action-bar"]')).toContainElement(button);
  });

  it('asks for a size only when there is more than one', async () => {
    stubApi();
    renderAt('/items/lst_a');
    await screen.findByRole('button', { name: /أضف إلى السلة/ });
    expect(screen.queryByRole('group', { name: 'المقاس' })).not.toBeInTheDocument();
  });

  it('still says when the only size is reserved or gone', async () => {
    stubApi((url) => (url === '/api/listings/lst_a' ? { listing: { ...LISTING, variants: [variant('var_m', 'M', 0)] } } : undefined));
    renderAt('/items/lst_a');
    expect(await screen.findByText('غير متوفر')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /أضف إلى السلة/ })).toBeDisabled();
  });

  it('shares the item link, or copies it where sharing is not available', async () => {
    stubApi(undefined, null);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText }, share: undefined }));
    renderAt('/items/lst_a');
    fireEvent.click(await screen.findByRole('button', { name: 'مشاركة القطعة' }));
    expect(await screen.findByText('نُسخ الرابط')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/items\/lst_a$/));
  });
});

describe('cart', () => {
  const groups = [cartGroup('a', 'personal', 9500), cartGroup('b', 'personal', 10000), cartGroup('c', 'merchant', 17000)];

  it('shows a photo per item, each return rule once, and a total that follows the delivery choice', async () => {
    stubApi((url) => (url === '/api/cart' ? { groups, defaultParcelDeliveryFeeAgorot: 2000 } : undefined));
    const { container } = renderAt('/cart');
    const total = async () => within(await screen.findByRole('group', { name: 'ملخص الطلب' })).getByText('الإجمالي').parentElement;
    expect(await total()).toHaveTextContent('₪365');
    expect(container.querySelectorAll('img[src$="-thumb.webp"]')).toHaveLength(3);
    expect(screen.getAllByText(/عيب غير معلن/)).toHaveLength(2);
    fireEvent.click(screen.getByRole('radio', { name: /توصيل مباشر/ }));
    expect(await total()).toHaveTextContent('₪425');
  });
});

describe('favourites and notifications', () => {
  it('gives saved items their own page, with the price drop', async () => {
    stubApi((url) => (url === '/api/favorites' ? { items: [FAVORITE] } : undefined));
    renderAt('/favorites');
    expect(await screen.findByRole('heading', { level: 1, name: 'المفضلة' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /جاكيت محفوظ/ })).toHaveAttribute('href', '/items/lst_a');
    expect(screen.getByText(/انخفض/)).toHaveTextContent('20%');
    expect(await screen.findByRole('button', { name: 'إزالة جاكيت محفوظ من المفضلة' })).toBeInTheDocument();
  });

  const headings = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

  it('starts the notifications page with the inbox', async () => {
    stubApi();
    renderAt('/notifications');
    await screen.findByRole('heading', { name: 'صندوق الإشعارات' });
    expect(headings().slice(0, 2)).toEqual(['صندوق الإشعارات', 'عمليات البحث المحفوظة']);
  });

  it('starts with the search form when the visitor came to save a search', async () => {
    stubApi();
    renderAt('/notifications?q=جاكيت');
    await screen.findByRole('heading', { name: 'صندوق الإشعارات' });
    expect(headings()[0]).toBe('عمليات البحث المحفوظة');
  });
});
