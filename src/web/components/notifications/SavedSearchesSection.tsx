import { Search } from 'lucide-react';
import { SavedSearchForm } from '@web/components/notifications/SavedSearchForm';
import { SavedSearchList } from '@web/components/notifications/SavedSearchList';
import { useSavedSearches } from '@web/components/notifications/use-saved-searches';
import { Card } from '@web/components/ui';

interface SavedSearchesSectionProps {
  userId?: string | null;
  initialQuery: string;
}

/** Saved searches: a form to save one and the list of saved ones. */
export function SavedSearchesSection({ userId = null, initialQuery }: SavedSearchesSectionProps) {
  const searches = useSavedSearches(userId, initialQuery);
  return (
    <Card className="space-y-5">
      <div className="flex items-center gap-2">
        <Search className="size-5 shrink-0 text-brand" aria-hidden="true" />
        <h2 className="m-0 text-heading font-bold text-ink">عمليات البحث المحفوظة</h2>
      </div>
      <SavedSearchForm searches={searches} />
      <div className="border-t border-line pt-4">
        <SavedSearchList searches={searches} />
      </div>
    </Card>
  );
}
