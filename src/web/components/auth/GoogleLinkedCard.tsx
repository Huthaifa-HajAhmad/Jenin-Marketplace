import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { Badge, Button } from '@web/components/ui';
import { unlinkGoogleAccount, type fetchMe } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

export function GoogleMark({ className = 'size-5 shrink-0' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

/** Shows the linked Google account state and two-tap unlink action (or guidance when blocked). */
export function GoogleLinkedCard({
  canUnlink = true,
  requiresPasswordToUnlink = false,
}: {
  canUnlink?: boolean;
  requiresPasswordToUnlink?: boolean;
}) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const unlink = useMutation({
    mutationFn: unlinkGoogleAccount,
    onSuccess: () => {
      setConfirming(false);
      qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (current) =>
        current?.user ? { ...current, user: { ...current.user, googleLinked: false } } : current);
    },
  });
  return (
    <div className="space-y-2 rounded-tile bg-brand-soft/60 p-4 ring-1 ring-inset ring-brand-line">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-subhead font-semibold text-ink">
          <GoogleMark className="size-5 shrink-0" />
          <span>حساب Google</span>
        </div>
        <Badge tone="brand" icon={CheckCircle2}>مرتبط</Badge>
      </div>
      <p role="status" className="text-caption font-medium text-ink">حساب Google مرتبط.</p>
      <p className="text-caption text-ink-muted">يمكنك الدخول به مباشرة في المرات القادمة.</p>
      {canUnlink ? (
        confirming ? (
          <div role="group" aria-label="تأكيد فك ربط Google" className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" disabled={unlink.isPending} onClick={() => setConfirming(false)}>
              إلغاء
            </Button>
            <Button variant="danger" size="sm" disabled={unlink.isPending} onClick={() => unlink.mutate()}>
              {unlink.isPending ? 'جارٍ الفك…' : 'تأكيد فك الربط'}
            </Button>
          </div>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
            فك الربط
          </Button>
        )
      ) : (
        <p className="text-caption text-ink-muted">
          {requiresPasswordToUnlink
            ? 'لإلغاء ربط Google، عيّن كلمة سر احتياطية أدناه أولاً حتى لا تفقد الدخول لحساب الإدارة.'
            : 'لإلغاء ربط Google، وثّق رقم هاتفك من قسم تأكيد رقم الهاتف أعلاه أولاً.'}
        </p>
      )}
      <ErrorBanner message={unlink.error?.message} />
    </div>
  );
}
