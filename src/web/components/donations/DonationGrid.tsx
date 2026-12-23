import { Gift, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import { DONATION_STATUS_LABELS_AR } from '@domain/donations/rules';
import { CATEGORY_SPECS, CONDITION_META, type AllowedCategory } from '@domain/listings/rules';
import { DonationBadge } from '@web/components/Badges';
import { Badge, Button, buttonClass, Card, EmptyState, Money } from '@web/components/ui';
import type { DonationDiscoveryItemDto } from '@web/lib/donation-api';

function CardAction({ item, onSelect }: { item: DonationDiscoveryItemDto; onSelect: () => void }) {
  if (item.isOwnListing) return <span className="text-caption font-medium text-ink-muted">تبرع منشور بواسطتك</span>;
  if (item.myRequest) return <Badge tone="donation">{DONATION_STATUS_LABELS_AR[item.myRequest.status]}</Badge>;
  return (
    <Button variant="primary" size="sm" className="w-full" onClick={onSelect}>
      طلب التبرع بسرية
    </Button>
  );
}

function DonationCard({ item, onSelect }: { item: DonationDiscoveryItemDto; onSelect: () => void }) {
  return (
    <Card as="article" className="flex flex-col justify-between gap-4">
      <div className="space-y-2.5">
        {item.photos[0] && <img src={item.photos[0].thumbUrl} alt={item.titleAr} className="h-44 w-full rounded-tile object-cover" />}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <DonationBadge />
            <Money agorot={0} className="text-caption font-semibold text-donation" />
          </div>
          <span className="text-caption text-ink-muted">
            {CATEGORY_SPECS[item.category as AllowedCategory]?.labelAr ?? item.category}
          </span>
        </div>
        <h3 className="m-0 text-subhead font-bold text-ink">{item.titleAr}</h3>
        <p className="m-0 text-caption text-ink-muted">
          المقاس:{' '}
          <bdi dir="ltr" className="tabular-nums">
            {item.sizeLabel}
          </bdi>{' '}
          • اللون: {item.colorAr} • {CONDITION_META[item.condition]?.ar ?? item.condition}
        </p>
        <p className="m-0 inline-flex items-center gap-1 text-caption text-ink-muted">
          <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{item.area}</span>
        </p>
      </div>
      <div className="border-t border-line pt-3">
        <CardAction item={item} onSelect={onSelect} />
      </div>
    </Card>
  );
}

interface DonationGridProps {
  items: DonationDiscoveryItemDto[];
  isLoading: boolean;
  hasFilters: boolean;
  onClearFilters: () => void;
  onSelectListing: (listingId: string) => void;
}

/** The available donations as cards, or a loading or empty state. */
export function DonationGrid({ items, isLoading, hasFilters, onClearFilters, onSelectListing }: DonationGridProps) {
  if (isLoading) {
    return (
      <Card>
        <p role="status" className="m-0 py-6 text-center text-body text-ink-muted">
          جارٍ تحميل التبرعات المتاحة...
        </p>
      </Card>
    );
  }
  if (items.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={Gift}
          title="لا توجد تبرعات الآن"
          action={
            <Link to="/sell" className={buttonClass({ variant: 'primary' })}>
              كن أول من يتبرع
            </Link>
          }
          secondaryAction={
            hasFilters ? (
              <Button variant="secondary" onClick={onClearFilters}>
                مسح التصفية
              </Button>
            ) : undefined
          }
        />
      </Card>
    );
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <DonationCard key={item.id} item={item} onSelect={() => onSelectListing(item.id)} />
      ))}
    </div>
  );
}
