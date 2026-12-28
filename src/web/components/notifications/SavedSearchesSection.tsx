import { Search } from 'lucide-react';
import { SavedSearchForm } from '@web/components/notifications/SavedSearchForm';
import { SavedSearchList } from '@web/components/notifications/SavedSearchList';
import { useSavedSearches } from '@web/components/notifications/use-saved-searches';
import { Card, Disclosure } from '@web/components/ui';

interface SavedSearchesSectionProps {
  userId?: string | null;
  initialQuery: string;
  initialFilters?: { query?: string; category?: string; area?: string; maxPrice?: string };
}

/**
 * Saved searches first, then the form that adds one. The form stays folded unless
 * the visitor pressed "حفظ البحث" on the browse page, which sends the active filters here.
 */
export function SavedSearchesSection({ userId = null, initialQuery, initialFilters }: SavedSearchesSectionProps) {
  const searches = useSavedSearches(userId, initialQuery, initialFilters);
  const hasPrefill = Boolean(
    initialQuery || initialFilters?.category || initialFilters?.area || initialFilters?.maxPrice,
  );
  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-heading font-bold text-ink">
          <Search className="size-5 shrink-0 text-brand" aria-hidden="true" />
          عمليات البحث المحفوظة
        </h2>
        <p className="text-caption text-ink-muted">نرسل لك إشعاراً عندما تُنشر قطعة تطابق بحثك.</p>
      </div>
      <SavedSearchList searches={searches} />
      <Disclosure label="إضافة بحث جديد" defaultOpen={hasPrefill}><SavedSearchForm searches={searches} /></Disclosure>
    </Card>
  );
}
