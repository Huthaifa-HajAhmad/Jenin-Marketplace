import { Skeleton } from '@web/components/ui/shadcn/skeleton';

/** Grey shapes in place of a page that is still loading. Screen readers hear one short line instead. */
export function PageLoading() {
  return (
    <div role="status" className="space-y-5">
      <span className="sr-only">جارٍ التحميل…</span>
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-28 w-full rounded-card" />
      <Skeleton className="h-28 w-full rounded-card" />
      <Skeleton className="h-28 w-full rounded-card" />
    </div>
  );
}
