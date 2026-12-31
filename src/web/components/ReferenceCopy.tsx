import { useEffect } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { shortReference } from '@web/lib/formatters';

export function ReferenceCopy({ id }: { id: string }) {
  const ref = shortReference(id);
  const copy = useMutation({ mutationFn: () => navigator.clipboard.writeText(ref) });
  const { isIdle, reset, submittedAt } = copy;
  useEffect(() => {
    if (isIdle) return;
    const timeout = window.setTimeout(reset, 2400);
    return () => window.clearTimeout(timeout);
  }, [isIdle, reset, submittedAt]);
  return (
    <span className="inline-flex flex-wrap items-center gap-tight text-caption text-ink-muted">
      <button type="button" aria-label={`نسخ الرقم ${ref}`} onClick={() => copy.mutate()}
        className="inline-flex min-h-11 items-center gap-tight rounded-control px-tight hover:bg-sunken active:bg-brand-soft">
        <bdi dir="ltr">{ref}</bdi>
        <Copy className="size-4" aria-hidden="true" />
      </button>
      <span aria-live="polite">{copy.isSuccess ? 'تم النسخ' : copy.isError ? 'تعذّر النسخ' : ''}</span>
    </span>
  );
}
