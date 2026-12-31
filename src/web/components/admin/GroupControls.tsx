import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { Button, Field, Input } from '@web/components/ui';
import { apiFetch } from '@web/lib/http';
import { shortReference } from '@web/lib/formatters';

const MIN_EXTRA_DAYS = 1;
const MAX_EXTRA_DAYS = 14;
const MIN_REASON_LENGTH = 3;

function postToGroup<T = unknown>(groupId: string, action: 'check-reminders' | 'extend-collection', body?: object) {
  return apiFetch<T>(`/api/admin/orders/groups/${encodeURIComponent(groupId)}/${action}`, {
    method: 'POST',
    body: body ? JSON.stringify(body) : undefined,
  });
}

/** How many extra days (1 to 14) and why. The parent keeps the values so they survive closing the form. */
function ExtendCollectionForm({ days, reason, onDaysChange, onReasonChange, canExtend, onConfirm }: {
  days: string;
  reason: string;
  onDaysChange: (days: string) => void;
  onReasonChange: (reason: string) => void;
  canExtend: boolean;
  onConfirm: () => void;
}) {
  return (
    <form
      className="grid gap-3 sm:grid-cols-[8rem_1fr]"
      onSubmit={(e) => {
        e.preventDefault();
        if (canExtend) onConfirm();
      }}
    >
      <Field label="عدد الأيام">
        {(control) => (
          <Input {...control} type="number" dir="ltr" inputMode="numeric" min={MIN_EXTRA_DAYS} max={MAX_EXTRA_DAYS} value={days} onChange={(e) => onDaysChange(e.target.value)} />
        )}
      </Field>
      <Field label="سبب التمديد">
        {(control) => <Input {...control} maxLength={400} value={reason} onChange={(e) => onReasonChange(e.target.value)} />}
      </Field>
      <Button type="submit" size="sm" disabled={!canExtend} fullWidthOnMobile className="sm:col-span-2">
        تأكيد التمديد
      </Button>
    </form>
  );
}

/** Staff tools for one shop-pickup parcel: send pickup reminders or give the buyer more days. */
export function GroupControls({
  groupId,
  isConsolidatedGroup = false,
}: {
  groupId: string;
  isConsolidatedGroup?: boolean;
}) {
  const [isExtending, setIsExtending] = useState(false);
  const [days, setDays] = useState('3');
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const reminders = useMutation({
    mutationFn: () => postToGroup<{ sentNow?: number[] }>(groupId, 'check-reminders'),
    onSuccess: (res) => {
      setNotice(
        (res?.sentNow?.length ?? 0) > 0
          ? 'أُرسل تذكير الاستلام للمشتري.'
          : 'لا يوجد تذكير مستحق حالياً (تُرسل التذكيرات تلقائياً في مواعيدها).',
      );
    },
    onMutate: () => setNotice(null),
  });
  const extend = useStaffAction(() =>
    postToGroup(groupId, 'extend-collection', { extraDays: Number(days), reason: reason.trim() }),
  );
  const extraDays = Number(days);
  const validDays = Number.isInteger(extraDays) && extraDays >= MIN_EXTRA_DAYS && extraDays <= MAX_EXTRA_DAYS;
  const canExtend = validDays && reason.trim().length >= MIN_REASON_LENGTH && !extend.isPending;

  return (
    <div className="space-y-group rounded-tile bg-sunken p-tile-pad">
      <p className="text-caption font-semibold text-ink">
        {isConsolidatedGroup ? (
          <>مهلة استلام الطلب المُجمّع <bdi dir="ltr" className="tabular-nums">{shortReference(groupId)}</bdi></>
        ) : (
          'مهلة استلام المشتري من المحل'
        )}
      </p>
      <div className="grid gap-related sm:flex sm:flex-wrap">
        <Button variant="secondary" size="sm" disabled={reminders.isPending} onClick={() => reminders.mutate()} fullWidthOnMobile>
          إرسال تذكير بالاستلام
        </Button>
        <Button variant="secondary" size="sm" aria-expanded={isExtending} onClick={() => setIsExtending((v) => !v)} fullWidthOnMobile>
          تمديد مهلة الاستلام
        </Button>
      </div>
      {isExtending && (
        <ExtendCollectionForm
          days={days}
          reason={reason}
          onDaysChange={setDays}
          onReasonChange={setReason}
          canExtend={canExtend}
          onConfirm={() => {
            setNotice(null);
            extend.mutate(undefined, { onSuccess: () => { setIsExtending(false); setReason(''); setNotice('تم تمديد مهلة الاستلام.'); } });
          }}
        />
      )}
      {notice && <NoticeBanner>{notice}</NoticeBanner>}
      <ErrorBanner message={(reminders.error ?? extend.error)?.message} />
    </div>
  );
}
