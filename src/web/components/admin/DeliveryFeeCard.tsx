import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { Button, Card, Field, Input } from '@web/components/ui';
import { Skeleton } from '@web/components/ui/shadcn/skeleton';
import { fetchAdminSystemStatus, updateAdminDeliveryFee } from '@web/lib/api';
import { invalidateAfterAdminMutation, queryKeys } from '@web/lib/query-keys';

const MAX_FEE_SHEKELS = 1000;

/** Runtime courier delivery fee setting, snapshotted per order at checkout. Admin only. */
export function DeliveryFeeCard({ userId }: { userId: string | null }) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: [...queryKeys.adminSystemStatus(), userId],
    queryFn: fetchAdminSystemStatus,
  });
  const currentAgorot = status.data?.operationalConfig?.parcelDeliveryFeeAgorot;
  const [draft, setDraft] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const shekels = draft ?? (currentAgorot !== undefined ? String(Math.round(currentAgorot / 100)) : '');

  const save = useMutation({
    mutationFn: (agorot: number) => updateAdminDeliveryFee(agorot),
    onSuccess: async () => {
      setDraft(null);
      setSaved(true);
      await Promise.all([
        invalidateAfterAdminMutation(qc),
        qc.invalidateQueries({ queryKey: ['cart'] }),
        qc.invalidateQueries({ queryKey: ['buyer-orders'] }),
        qc.invalidateQueries({ queryKey: ['donations-listings'] }),
      ]);
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const trimmed = shekels.trim();
    if (!/^\d+$/.test(trimmed)) {
      setValidationError('أدخل أجرة التوصيل بالشيكل الكامل (رقم صحيح من 0 إلى 1000).');
      return;
    }
    const numeric = Number(trimmed);
    if (!Number.isInteger(numeric) || numeric < 0 || numeric > MAX_FEE_SHEKELS) {
      setValidationError('أدخل قيمة بين 0 و1000 شيكل.');
      return;
    }
    setValidationError(null);
    save.mutate(numeric * 100);
  }

  return (
    <Card id="delivery-fee-settings" aria-labelledby="delivery-fee-title" className="scroll-mt-28 space-y-4">
      <h2 id="delivery-fee-title" className="text-heading font-semibold text-ink">أجرة التوصيل</h2>
      {status.isPending ? (
        <Skeleton className="h-20" />
      ) : (
        <form noValidate onSubmit={handleSubmit} className="space-y-3">
          <Field
            label="أجرة التوصيل لكل طرد (بالشيكل)"
            hint="تُطبَّق على الطلبات الجديدة فقط؛ تحتفظ الطلبات والحجوزات السابقة بالأجرة وقت إرسالها."
            error={validationError ?? undefined}
          >
            {(control) => (
              <Input
                {...control}
                dir="ltr"
                inputMode="numeric"
                className="max-w-40 tabular-nums"
                value={shekels}
                onChange={(e) => {
                  setSaved(false);
                  setDraft(e.target.value);
                }}
              />
            )}
          </Field>
          {saved && <NoticeBanner>تم تحديث أجرة التوصيل.</NoticeBanner>}
          <ErrorBanner message={(status.error ?? save.error)?.message} />
          <Button type="submit" disabled={save.isPending || status.isError} fullWidthOnMobile>
            {save.isPending ? 'جارٍ الحفظ…' : 'حفظ أجرة التوصيل'}
          </Button>
        </form>
      )}
    </Card>
  );
}
