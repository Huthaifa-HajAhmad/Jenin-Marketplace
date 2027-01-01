// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FavoriteButton } from '../../src/web/components/FavoriteButton';
import { CardFavoriteButton } from '../../src/web/components/listings/CardFavoriteButton';
import { ListingCard } from '../../src/web/components/listings/ListingCard';
import type { ListingItemDto } from '../../src/web/lib/listing-api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const POP = 'motion-safe:animate-favorite-pop';
const USER = { id: 'u1', phoneVerified: true, isAdultConfirmed: true };

function stubApi(saved: boolean) {
  let isFavorited = saved;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/auth/me')) return Response.json({ user: USER });
    if (init?.method === 'POST') isFavorited = true;
    if (init?.method === 'DELETE') isFavorited = false;
    if (url.endsWith('/api/favorites')) return Response.json({ items: isFavorited ? [{ listingId: 'l1' }] : [] });
    return Response.json({ isFavorited });
  }));
}

function wrap(children: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function listing(sellerChannel: 'personal' | 'merchant', stock: number): ListingItemDto {
  return {
    id: 'l1', sellerChannel, listingType: 'sale', serviceMode: 'self', category: 'tops', titleAr: 'بلوزة',
    sizeLabel: 'M', condition: 'like_new', priceAgorot: 5000, regularPriceAgorot: null, discountPct: null, photos: [],
    variants: [{ id: 'v1', availableStock: stock }],
  } as unknown as ListingItemDto;
}

it('shows the size and price of the remaining piece instead of the sold-out first size', () => {
  stubApi(false);
  const item = listing('merchant', 0);
  const first = item.variants![0]!;
  wrap(<ListingCard item={{ ...item, variants: [
    { ...first, sizeLabel: 'M' },
    { ...first, id: 'v2', sizeLabel: 'XL', availableStock: 1, variantPriceAgorot: 7200 },
  ] }} />);
  expect(screen.getByText('XL')).toBeVisible();
  expect(screen.getByRole('link')).toHaveTextContent('72');
  expect(screen.getByText('بقيت قطعة واحدة')).toBeVisible();
});

it('says when a shop has one piece left, and stays quiet otherwise', () => {
  stubApi(false);
  wrap(<ListingCard item={listing('merchant', 1)} />);
  expect(screen.getByText('بقيت قطعة واحدة')).toBeInTheDocument();
  cleanup();

  wrap(<ListingCard item={listing('merchant', 3)} />);
  expect(screen.queryByText('بقيت قطعة واحدة')).not.toBeInTheDocument();
  cleanup();

  // A personal sale is a single piece by nature.
  wrap(<ListingCard item={listing('personal', 1)} />);
  expect(screen.queryByText('بقيت قطعة واحدة')).not.toBeInTheDocument();
});

it('keeps the heart outside the product link', async () => {
  stubApi(false);
  wrap(<ListingCard item={listing('personal', 1)} />);
  const heart = await screen.findByRole('button', { name: 'إضافة بلوزة للمفضلة' });
  expect(screen.getByRole('link')).not.toContainElement(heart);
  expect(screen.getByRole('link')).toHaveAttribute('href', '/items/l1');
});

it.each([
  ['card', <CardFavoriteButton listingId="l1" title="بلوزة" />],
  ['product page', <FavoriteButton listingId="l1" />],
])('pops the %s heart only when the user saves', async (_name, button) => {
  stubApi(false);
  const { container } = wrap(button);
  const heart = await screen.findByRole('button');
  await waitFor(() => expect(heart).toBeEnabled());
  expect(container.innerHTML).not.toContain(POP);

  fireEvent.click(heart);
  await waitFor(() => expect(heart).toHaveAttribute('aria-pressed', 'true'));
  expect(container.innerHTML).toContain(POP);

  await waitFor(() => expect(heart).toBeEnabled());
  fireEvent.click(heart);
  await waitFor(() => expect(heart).toHaveAttribute('aria-pressed', 'false'));
  expect(container.innerHTML).not.toContain(POP);
});

it.each([
  ['card', <CardFavoriteButton listingId="l1" title="بلوزة" />],
  ['product page', <FavoriteButton listingId="l1" />],
])('does not pop an already saved %s heart', async (_name, button) => {
  stubApi(true);
  const { container } = wrap(button);
  await waitFor(() => expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true'));
  expect(container.innerHTML).not.toContain(POP);
});
