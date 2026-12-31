import { Search } from 'lucide-react';
import { CATEGORY_SPECS } from '@domain/listings/rules';
import { DonationGrid } from '@web/components/donations/DonationGrid';
import { DonationRequestCard } from '@web/components/donations/DonationRequestCard';
import type { DonationRequestPayload } from '@web/components/donations/use-donation-mutations';
import { useDonationRequestForm } from '@web/components/donations/use-donation-request-form';
import { Input, Select } from '@web/components/ui';
import type { DonationDiscoveryItemDto } from '@web/lib/donation-api';

interface DonationDiscoverySectionProps {
  items: DonationDiscoveryItemDto[];
  focusedItem: DonationDiscoveryItemDto | null;
  searchQuery: string;
  selectedCategory: string;
  isLoading: boolean;
  isSubmitting: boolean;
  onSearchChange: (q: string) => void;
  onCategoryChange: (cat: string) => void;
  onSelectListing: (listingId: string | null) => void;
  onSubmitRequest: (listingId: string, payload: DonationRequestPayload) => Promise<unknown>;
}

type FilterProps = Pick<DonationDiscoverySectionProps, 'searchQuery' | 'selectedCategory' | 'onSearchChange' | 'onCategoryChange'>;

function DonationFilters({ searchQuery, selectedCategory, onSearchChange, onCategoryChange }: FilterProps) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="relative sm:col-span-2">
        <Search
          className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
          aria-hidden="true"
        />
        <Input
          type="search"
          aria-label="البحث في التبرعات المتاحة"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="ابحث في التبرعات..."
          className="ps-10 pe-3"
        />
      </div>
      <Select aria-label="تصفية حسب التصنيف" value={selectedCategory} onChange={(e) => onCategoryChange(e.target.value)}>
        <option value="">كل التصنيفات</option>
        {Object.values(CATEGORY_SPECS).map((spec) => (
          <option key={spec.id} value={spec.id}>
            {spec.labelAr}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** Search the available donations, open one, and send a private request for it. */
export function DonationDiscoverySection(props: DonationDiscoverySectionProps) {
  const { items, focusedItem, isLoading, isSubmitting, onSearchChange, onCategoryChange, onSelectListing } = props;
  const form = useDonationRequestForm(focusedItem, props.onSubmitRequest);
  return (
    <div className="space-y-cluster">
      <DonationFilters {...props} />
      {focusedItem && (
        <DonationRequestCard item={focusedItem} form={form} isSubmitting={isSubmitting} onClose={() => onSelectListing(null)} />
      )}
      <DonationGrid
        items={items}
        isLoading={isLoading}
        hasFilters={Boolean(props.searchQuery.trim() || props.selectedCategory)}
        onClearFilters={() => {
          onSearchChange('');
          onCategoryChange('');
        }}
        onSelectListing={onSelectListing}
      />
    </div>
  );
}
