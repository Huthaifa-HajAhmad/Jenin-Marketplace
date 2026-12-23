import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { OWNER_HOUR_CATEGORY_LABELS_AR, type OwnerHourEntryDto } from '@domain/reports/types';
import { Digits } from '@web/components/reports/report-card-parts';
import { formatYmdArabic } from '@web/components/reports/report-dates';
import { Button, Money } from '@web/components/ui';

interface DeleteProps {
  entry: OwnerHourEntryDto;
  confirming: boolean;
  deleting: boolean;
  setConfirmDeleteId: (id: string | null) => void;
  onDeleteEntry: (entryId: string) => void;
}

/** A bin button that asks for confirmation before it deletes the entry. */
function DeleteEntryButton({ entry, confirming, deleting, setConfirmDeleteId, onDeleteEntry }: DeleteProps) {
  if (!confirming) {
    return (
      <Button
        variant="ghost"
        size="sm"
        aria-label={`حذف سجل ${entry.workDate}`}
        disabled={deleting}
        onClick={() => setConfirmDeleteId(entry.id)}
        className="text-danger hover:bg-danger-soft"
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </Button>
    );
  }
  return (
    <div className="flex items-center gap-1.5">
      <Button
        variant="danger"
        size="sm"
        disabled={deleting}
        onClick={() => {
          setConfirmDeleteId(null);
          onDeleteEntry(entry.id);
        }}
      >
        تأكيد
      </Button>
      <Button variant="secondary" size="sm" onClick={() => setConfirmDeleteId(null)}>
        إلغاء
      </Button>
    </div>
  );
}

function EntryRow(props: DeleteProps) {
  const { entry } = props;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-caption">
      <div className="space-y-0.5">
        <div className="font-semibold text-ink">
          {formatYmdArabic(entry.workDate)} — {OWNER_HOUR_CATEGORY_LABELS_AR[entry.category]}
        </div>
        {entry.notesAr && <div className="text-ink-muted">{entry.notesAr}</div>}
      </div>
      <div className="flex items-center gap-3">
        <span className="font-semibold text-ink">
          <Digits>{entry.durationMinutes}</Digits> دقيقة
        </span>
        {entry.expenseAgorot > 0 && (
          <span className="font-medium text-accent">
            مصروف: <Money agorot={entry.expenseAgorot} />
          </span>
        )}
        <DeleteEntryButton {...props} />
      </div>
    </div>
  );
}

/** Every owner-hours entry in the chosen period, each with a delete button. */
export function OwnerHourLog({
  entries,
  isDeletingId,
  onDeleteEntry,
}: {
  entries: OwnerHourEntryDto[];
  isDeletingId: string | null;
  onDeleteEntry: (entryId: string) => void;
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  return (
    <div className="space-y-2.5 border-t border-line pt-4">
      <h3 className="m-0 text-subhead font-bold text-ink">
        سجل الساعات المسجّلة (<Digits>{entries.length}</Digits>)
      </h3>
      {entries.length === 0 ? (
        <p className="m-0 text-caption text-ink-muted">لا توجد ساعات مسجّلة في هذه الفترة بعد.</p>
      ) : (
        <div className="divide-y divide-line rounded-tile bg-sunken">
          {entries.map((entry) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              confirming={confirmDeleteId === entry.id}
              deleting={isDeletingId === entry.id}
              setConfirmDeleteId={setConfirmDeleteId}
              onDeleteEntry={onDeleteEntry}
            />
          ))}
        </div>
      )}
    </div>
  );
}
