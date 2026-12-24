import { Search } from 'lucide-react';
import { SavedSearchForm } from '@web/components/notifications/SavedSearchForm';
import { SavedSearchList } from '@web/components/notifications/SavedSearchList';
import { useSavedSearches } from '@web/components/notifications/use-saved-searches';
import { Card, Disclosure } from '@web/components/ui';

interface SavedSearchesSectionProps {
  userId?: string | null;
  initialQuery: string;
}

/**
 * Saved searches first, then the form that adds one. The form stays folded unless
 * the visitor pressed "حفظ البحث" on the browse page, which sends the search text here.
 */
export function SavedSearchesSection({ userId = null, initialQuery }: SavedSearchesSectionProps) {
  const searches = useSavedSearches(userId, initialQuery);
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
      <Disclosure label="إضافة بحث جديد" defaultOpen={initialQuery !== ''}><SavedSearchForm searches={searches} /></Disclosure>
    </Card>
  );
}
