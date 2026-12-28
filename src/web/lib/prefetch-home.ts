import type { QueryClient } from '@tanstack/react-query';
import { DEFAULT_FILTERS } from '@web/components/listings/catalog-address';
import { catalogPagesOptions } from '@web/components/listings/use-catalog-browse';
import { fetchMe } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** Photos in the first two rows on a phone. */
const FIRST_PHOTOS = 4;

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
 * Starts the account request early on every route so the shell and /auth settle right away.
 * On the home page, also requests the listings and the first photos before React renders.
 */
export async function bootstrapHomeLoad(queryClient: QueryClient): Promise<void> {
  void queryClient.prefetchQuery({ queryKey: queryKeys.me(), queryFn: fetchMe, staleTime: 30_000 });
  if (window.location.pathname !== '/' || window.location.search !== '') {
    return;
  }
  const catalog = catalogPagesOptions({ ...DEFAULT_FILTERS, sellerId: '' });
  await queryClient.prefetchInfiniteQuery(catalog);
  const items = queryClient.getQueryData(catalog.queryKey)?.pages[0]?.items ?? [];
  const photos = items.slice(0, FIRST_PHOTOS).flatMap((item) => item.photos[0]?.thumbUrl ?? []);
  if (photos.length > 0) await Promise.race(photos.map(preloadPhoto));
}
