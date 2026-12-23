import { Button } from '@web/components/ui';

/**
 * The publish button stays active while answers are missing: pressing it shows
 * every missing answer and moves to the first one.
 */
export function PublishButton({ hasErrors, isPending }: { hasErrors: boolean; isPending: boolean }) {
  return (
    <div className="grid gap-2">
      {hasErrors && <p role="alert" className="text-caption font-medium text-danger">أكمل الحقول المعلّمة بالأحمر ثم انشر.</p>}
      <Button type="submit" fullWidthOnMobile disabled={isPending}>
        {isPending ? 'جاري النشر...' : 'نشر القطعة'}
      </Button>
    </div>
  );
}
