import type { QueryClient } from '@tanstack/react-query';
import { DEFAULT_FILTERS } from '@web/components/listings/catalog-address';
import { catalogPagesOptions } from '@web/components/listings/use-catalog-browse';

/** Photos in the first two rows on a phone. */
const FIRST_PHOTOS = 4;
/** Fonts start by this time even when the listings are slow or missing. */
const FONTS_LATEST_MS = 1200;

function loadWebFonts(): void {
  void import('@web/lib/fonts.css');
}

/** Asks the browser for one photo early; settles when it arrives or fails. */
function preloadPhoto(href: string): Promise<void> {
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'image';
    link.href = href;
    link.setAttribute('fetchpriority', 'high');
    link.onload = link.onerror = () => resolve();
    document.head.appendChild(link);
  });
}

/**
 * On the home page, requests the listings and the first photos before React starts,
 * and the fonts after the first photo, because 270 kB of fonts would hold the photos
 * back on a slow connection. Text shows in a system font until then.
 */
export async function bootstrapHomeLoad(queryClient: QueryClient): Promise<void> {
  if (window.location.pathname !== '/' || window.location.search !== '') {
    loadWebFonts();
    return;
  }
  // Importing the same file twice does nothing, so the timer needs no cancelling.
  window.setTimeout(loadWebFonts, FONTS_LATEST_MS);
  const catalog = catalogPagesOptions({ ...DEFAULT_FILTERS, sellerId: '' });
  await queryClient.prefetchInfiniteQuery(catalog);
  const items = queryClient.getQueryData(catalog.queryKey)?.pages[0]?.items ?? [];
  const photos = items.slice(0, FIRST_PHOTOS).flatMap((item) => item.photos[0]?.thumbUrl ?? []);
  if (photos.length > 0) await Promise.race(photos.map(preloadPhoto));
  loadWebFonts();
}
