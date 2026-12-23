import type { ListingDraft } from '@web/components/listings/create/listing-draft';
import { PHOTO_HINT_ID } from '@web/components/listings/create/PhotoDropzone';
import { Button } from '@web/components/ui';

/** Why the listing cannot be published yet: no photo, or an extra size row with only one of size and colour. */
function blockReason(draft: ListingDraft, needsPhoto: boolean): string | null {
  if (needsPhoto) return 'أضف صورة واحدة على الأقل';
  const hasIncompleteVariant =
    draft.editorMode === 'advanced' &&
    draft.extraVariants.some(
      (row) => Boolean(row.sizeLabel.trim() || row.colorAr.trim()) && (!row.sizeLabel.trim() || !row.colorAr.trim()),
    );
  return hasIncompleteVariant ? 'أكمل المقاس واللون أو احذف السطر الناقص' : null;
}

/** The publish button, with the reason it is disabled shown above it and linked for screen readers. */
export function PublishButton({ draft, needsPhoto, isPending }: { draft: ListingDraft; needsPhoto: boolean; isPending: boolean }) {
  const reason = blockReason(draft, needsPhoto);
  return (
    <div className="grid gap-2">
      {reason && <p id="submit-reason" className="m-0 text-caption text-ink-muted">{reason}</p>}
      <Button
        type="submit"
        fullWidthOnMobile
        disabled={isPending || Boolean(reason)}
        aria-describedby={reason ? `submit-reason ${PHOTO_HINT_ID}` : undefined}
      >
        {isPending ? 'جاري النشر...' : 'نشر القطعة'}
      </Button>
    </div>
  );
}
