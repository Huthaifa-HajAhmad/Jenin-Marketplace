import { RefreshCw, Search, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { SavedSearches } from '@web/components/notifications/use-saved-searches';
import { Button, buttonClass, EmptyState, Money } from '@web/components/ui';
import type { SavedSearchDto } from '@web/lib/notification-api';

function SearchSummary({ s }: { s: SavedSearchDto }) {
  return (
    <div className="space-y-0.5">
      <p className="m-0 text-subhead font-semibold text-ink">{s.labelAr}</p>
      <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-ink-muted">
        {s.queryText && <span>الكلمات: {s.queryText}</span>}
        {s.area && <span>المنطقة: {s.area}</span>}
        {s.maxPriceAgorot !== null && (
          <span>
            حتى <Money agorot={s.maxPriceAgorot} />
          </span>
        )}
        {!s.queryText && !s.area && s.maxPriceAgorot === null && <span>تصفية محفوظة</span>}
      </p>
    </div>
  );
}

function SearchActions({ s, searches: { check, toggle, remove } }: { s: SavedSearchDto; searches: SavedSearches }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="secondary" size="sm" disabled={check.isPending} onClick={() => check.mutate(s.id)}>
        <RefreshCw className="size-3.5" aria-hidden="true" />
        <span>فحص التطابقات</span>
      </Button>
      <Button variant="secondary" size="sm" disabled={toggle.isPending} onClick={() => toggle.mutate({ id: s.id, isActive: !s.isActive })}>
        {s.isActive ? 'إيقاف مؤقت' : 'تفعيل'}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label="حذف البحث المحفوظ"
        disabled={remove.isPending}
        onClick={() => remove.mutate(s.id)}
        className="text-danger hover:bg-danger-soft"
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </Button>
    </div>
  );
}

function SavedSearchRow({ s, searches }: { s: SavedSearchDto; searches: SavedSearches }) {
  return (
    <li className="space-y-2.5 rounded-tile bg-sunken p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SearchSummary s={s} />
        <SearchActions s={s} searches={searches} />
      </div>
      {s.recentMatches.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {s.recentMatches.map((m) => (
            <Link
              key={m.listingId}
              to={`/items/${m.listingId}`}
              className="inline-flex items-center gap-1.5 rounded-control bg-brand-soft px-2.5 py-1 text-caption font-medium text-brand no-underline hover:underline"
            >
              <span>{m.titleAr}</span>
              <Money agorot={m.priceAgorot} />
            </Link>
          ))}
        </div>
      )}
    </li>
  );
}

/** The saved searches, each with its latest matches and check, pause and delete buttons. */
export function SavedSearchList({ searches }: { searches: SavedSearches }) {
  if (searches.isLoading) {
    return (
      <p role="status" className="m-0 text-body text-ink-muted">
        جارٍ تحميل عمليات البحث المحفوظة...
      </p>
    );
  }
  if (searches.searches.length === 0) {
    return (
      <EmptyState
        icon={Search}
        title="لا توجد عمليات بحث محفوظة بعد"
        headingLevel={3}
        action={
          <Link to="/" className={buttonClass({ variant: 'secondary', size: 'sm' })}>
            احفظ بحثاً من صفحة التصفح
          </Link>
        }
      />
    );
  }
  return (
    <ul className="m-0 list-none space-y-3 p-0">
      {searches.searches.map((s) => (
        <SavedSearchRow key={s.id} s={s} searches={searches} />
      ))}
    </ul>
  );
}
