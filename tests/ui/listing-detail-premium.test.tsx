// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ListingGallery } from '@web/components/listings/ListingGallery';
import { ListingDetailPage } from '@web/pages/ListingDetailPage';

const BUYER = {
  id: 'usr_buyer', aliasName: 'سلمى', area: 'جنين', role: 'user', phoneMasked: '+9705***222', phoneVerified: true,
  isAdultConfirmed: true, isApprovedMerchant: false, merchantApplicationStatus: 'none', shopName: null, isFlagged: false,
};
const photo = (id: string) => ({ id, displayUrl: `/uploads/${id}-display.webp`, thumbUrl: `/uploads/${id}-thumb.webp`, width: 600, height: 720 });
const variant = (sizeLabel: string, availableStock: number, more: object = {}) => ({
  id: `var_${sizeLabel}`, sizeLabel, colorAr: 'زيتي', physicalStock: availableStock, activeReservedQty: 0, availableStock,
  variantPriceAgorot: null, isInspectionReserved: false, isInspected: false, ...more,
});
const LISTING = {
  id: 'lst_a', sellerChannel: 'merchant', listingType: 'sale', serviceMode: 'self', category: 'dresses', titleAr: 'فستان زيتي',
  descriptionAr: 'وصف الفستان', brand: null, colorAr: 'زيتي', sizeLabel: 'S', sizeType: 'letter', condition: 'like_new', isSealed: false,
  noKnownDefects: true, defects: [], defectDetails: null, measurements: {}, priceAgorot: 15000, regularPriceAgorot: 20000, discountPct: 25,
  isNegotiable: false, fulfillmentOptions: ['shop_pickup'], area: 'جنين', moderationStatus: 'active', isInspected: false,
  hasCatalogPhoto: false, expiresAt: '2027-02-01T00:00:00.000Z', createdAt: '2026-12-17T00:00:00.000Z', photos: [],
  variants: [variant('S', 0), variant('M', 1), variant('L', 4)],
  seller: { id: 'usr_seller', displayName: 'بوتيك', area: 'جنين', sellerChannel: 'merchant', isVerifiedMerchant: true, completedSalesCount: 2, activeListingsCount: 2 },
};

function renderPage({ listing = {}, user = BUYER, onAdd }: { listing?: object; user?: typeof BUYER | null; onAdd?: () => Promise<Response> } = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user });
    if (url === '/api/listings/lst_a') return Response.json({ listing: { ...LISTING, ...listing } });
    if (url === '/api/cart/items' && init?.method === 'POST' && onAdd) return onAdd();
    if (url === '/api/cart') return Response.json({ groups: [] });
    return Response.json({ items: [] });
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/items/lst_a']}>
        <Routes><Route path="/items/:id" element={<ListingDetailPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetchMock;
}
const size = (name: RegExp) => within(screen.getByRole('group', { name: 'المقاس' })).getByRole('button', { name });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('sizes', () => {
  it('keeps the last-piece notice when a shop offers just one size', async () => {
    renderPage({ listing: { variants: [variant('M', 1)] } });
    expect(await screen.findByText('بقيت قطعة واحدة')).toBeVisible();
  });

  it.each([['guest', null], ['buyer', BUYER]] as const)('opens on a size the %s can have, and says when it is the last piece', async (_, user) => {
    renderPage({ user });
    await screen.findByRole('group', { name: 'المقاس' });
    expect(size(/^M/)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('بقيت قطعة واحدة')).toBeInTheDocument();
    fireEvent.click(size(/^L/));
    expect(screen.getByText('المتوفر: 4')).toBeInTheDocument();
    expect(screen.queryByText('بقيت قطعة واحدة')).not.toBeInTheDocument();
  });

  it('names a sold-out size and blocks buying it', async () => {
    renderPage();
    await screen.findByRole('group', { name: 'المقاس' });
    expect(size(/^S/)).toHaveAccessibleName('S · زيتي · غير متوفر');
    fireEvent.click(size(/^S/));
    expect(screen.getByText('غير متوفر')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'أضف إلى السلة' })).toBeDisabled();
  });

  it('tells a piece another buyer is holding apart from one that is gone', async () => {
    renderPage({ listing: { variants: [variant('M', 0, { physicalStock: 1, activeReservedQty: 1 })] } });
    expect(await screen.findByText('محجوز حالياً')).toBeInTheDocument();
  });

  it('shows the chosen size under the title', async () => {
    renderPage();
    await screen.findByRole('group', { name: 'المقاس' });
    fireEvent.click(size(/^L/));
    expect(screen.getByText(/^المقاس/, { selector: 'span' })).toHaveTextContent('المقاس L');
  });
});

it('strikes out the regular price only when the chosen size costs less', async () => {
  renderPage({ listing: { variants: [variant('M', 2), variant('L', 2, { variantPriceAgorot: 20000 })] } });
  await screen.findByRole('group', { name: 'المقاس' });
  expect(screen.getByText('₪200')).toBeInTheDocument();
  expect(screen.getByText(/^خصم/)).toHaveTextContent('خصم 25%');
  fireEvent.click(size(/^L/));
  // Only the real price is left: under the title and in the buy bar.
  expect(screen.getAllByText('₪200').every((node) => !node.closest('s'))).toBe(true);
  expect(screen.queryByText(/^خصم/)).not.toBeInTheDocument();
});

it('shows that adding is under way, keeps focus on the button and sends one request', async () => {
  let answer: (response: Response) => void = () => undefined;
  const fetchMock = renderPage({ onAdd: () => new Promise<Response>((resolve) => { answer = resolve; }) });
  const button = await screen.findByRole('button', { name: 'أضف إلى السلة' });
  button.focus();
  fireEvent.click(button);
  await waitFor(() => expect(button).toHaveTextContent('جارٍ الإضافة…'));
  expect(button).toHaveAttribute('aria-busy', 'true');
  expect(button).toHaveFocus();
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(fetchMock.mock.calls.filter(([url]) => String(url) === '/api/cart/items')).toHaveLength(1);
  answer(Response.json({ error: 'الكمية غير متوفرة' }, { status: 409 }));
  expect(await screen.findByRole('alert')).toHaveTextContent('الكمية غير متوفرة');
  expect(button).toHaveTextContent('أضف إلى السلة');
});

it('splits the details into named sections', async () => {
  renderPage();
  for (const name of ['وصف القطعة', 'التسليم والإرجاع', 'الحالة والعيوب', 'البائع']) {
    expect(await screen.findByRole('region', { name })).toBeInTheDocument();
  }
});

describe('photo gallery', () => {
  const WIDTH = 400;
  function renderGallery(ids = ['a', 'b', 'c']) {
    render(<ListingGallery photos={ids.map(photo)} title="فستان" hasCatalogPhoto={false} />);
    const track = screen.getByRole('group', { name: 'صور القطعة' });
    Object.defineProperty(track, 'clientWidth', { value: WIDTH });
    return track;
  }

  it('moves with the arrows and stops at both ends', () => {
    const track = renderGallery();
    const previous = screen.getByRole('button', { name: 'الصورة السابقة' });
    const next = screen.getByRole('button', { name: 'الصورة التالية' });
    expect(previous).toHaveAttribute('aria-disabled', 'true');
    for (const index of [1, 2]) {
      fireEvent.click(next);
      // Right to left: later photos are on the left, below zero.
      expect(track.scrollLeft).toBe(-index * WIDTH);
      fireEvent.scroll(track);
    }
    expect(next).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(next);
    expect(track.scrollLeft).toBe(-2 * WIDTH);
    expect(screen.getByRole('button', { name: 'الصورة 3' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('الصورة 3 من 3')).toHaveAttribute('aria-live', 'polite');
  });

  it('leaves browser shortcuts alone and accepts two presses before scrolling finishes', () => {
    const track = renderGallery();
    expect(fireEvent.keyDown(track, { key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(track.scrollLeft).toBe(0);
    fireEvent.keyDown(track, { key: 'ArrowLeft' });
    fireEvent.keyDown(track, { key: 'ArrowLeft' });
    expect(track.scrollLeft).toBe(-2 * WIDTH);
  });

  it('keeps the photo number in range during elastic scrolling at either end', () => {
    const track = renderGallery();
    for (const [offset, number] of [[WIDTH, 1], [-3 * WIDTH, 3]] as const) {
      track.scrollLeft = offset;
      fireEvent.scroll(track);
      expect(screen.getByText(`الصورة ${number} من 3`)).toBeInTheDocument();
    }
  });

  it('follows the keyboard in reading direction', () => {
    const track = renderGallery();
    for (const [key, index] of [['ArrowLeft', 1], ['End', 2], ['ArrowRight', 1], ['Home', 0]] as const) {
      fireEvent.keyDown(track, { key });
      expect(track.scrollLeft).toBeCloseTo(-index * WIDTH);
      fireEvent.scroll(track);
    }
  });

  it('has no controls for a single photo', () => {
    renderGallery(['a']);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
