import { useQueryClient } from '@tanstack/react-query';
import type { ListingItemDto } from '@web/lib/listing-api';
import { queryKeys } from '@web/lib/query-keys';
import { ChevronLeft, ImageOff } from 'lucide-react';
import { Link } from 'react-router-dom';

export function ProductLink({ id, title, size, photo, reservePhoto }: {
  id: string;
  title: string;
  size?: string;
  reservePhoto?: boolean;
  photo?: string | null;
}) {
  // Reuse a viewed photo without requesting a product page for every past order.
  const client = useQueryClient();
  const thumbnail = photo ?? client.getQueryData<{ listing: ListingItemDto }>(queryKeys.listing(id))?.listing?.photos?.[0]?.thumbUrl;
  const frame = 'aspect-[4/5] w-12 shrink-0 rounded-control bg-sunken outline outline-1 -outline-offset-1 outline-black/10';
  return (
    <Link to={`/items/${id}`} className="inline-flex min-h-11 min-w-0 max-w-full items-center gap-related rounded-control text-subhead font-semibold text-brand no-underline transition-colors duration-150 hover:bg-brand-soft active:bg-brand-soft">
      {thumbnail ? (
        <img src={thumbnail} alt="" loading="lazy" className={`${frame} object-cover`} />
      ) : reservePhoto && (
        <span className={`${frame} grid place-items-center text-ink-muted`}><ImageOff className="size-5" aria-hidden="true" /></span>
      )}
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <bdi className="underline underline-offset-4">{title}</bdi>
        {size && <span className="block text-caption font-medium text-ink-muted">المقاس <bdi dir="ltr">{size}</bdi></span>}
      </span>
      <ChevronLeft aria-hidden="true" className="size-4 shrink-0" />
    </Link>
  );
}
