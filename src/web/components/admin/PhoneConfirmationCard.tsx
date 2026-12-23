import { useQuery } from '@tanstack/react-query';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { usePhoneConfirmation, type PhoneConfirmationForm } from '@web/components/admin/use-phone-confirmation';
import { Button, Card, Field, Input, Textarea } from '@web/components/ui';
import { fetchAdminPhoneConfirmations } from '@web/lib/api';
import { formatPalestineDateTime } from '@web/lib/formatters';
import { queryKeys } from '@web/lib/query-keys';

type RecentConfirmation = Awaited<ReturnType<typeof fetchAdminPhoneConfirmations>>['items'][number];

function SenderFields({ form }: { form: PhoneConfirmationForm }) {
  return (
    <>
      <Field label="المرجع الوارد">
        {(control) => (
          <Input {...control} dir="ltr" autoComplete="off" placeholder="otp_..." value={form.reference} onChange={(e) => form.setReference(e.target.value)} />
        )}
      </Field>
      <Field label="رقم المرسل الظاهر مع رمز الدولة" hint="كما ظهر فعلاً على هاتف المحل أو في المكالمة، وليس من صورة شاشة.">
        {(control) => (
          <Input
            {...control}
            type="tel"
            dir="ltr"
            autoComplete="off"
            placeholder="+970 599 123 456"
            value={form.senderPhone}
            onChange={(e) => form.setSenderPhone(e.target.value)}
          />
        )}
      </Field>
    </>
  );
}

function ConfirmationForm({ form }: { form: PhoneConfirmationForm }) {
  const { confirm } = form;
  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (form.canConfirm) confirm.mutate();
      }}
    >
      <Field label="لصق رسالة واتساب">
        {(control) => (
          <Textarea
            {...control}
            rows={2}
            placeholder="الصق الرسالة كما وصلت لتعبئة المرجع والرقم"
            value={form.pasted}
            onChange={(e) => form.readPastedMessage(e.target.value)}
          />
        )}
      </Field>
      <SenderFields form={form} />
      <Field label="ملاحظة التحقق (اختياري)">
        {(control) => (
          <Input {...control} maxLength={160} placeholder="مثال: مكالمة واردة" value={form.note} onChange={(e) => form.setNote(e.target.value)} />
        )}
      </Field>
      <Button type="submit" fullWidthOnMobile disabled={confirm.isPending || !form.canConfirm}>
        {confirm.isPending ? 'جاري التأكيد...' : 'تأكيد رقم المشارك'}
      </Button>
    </form>
  );
}

function RecentConfirmations({ items }: { items: readonly RecentConfirmation[] }) {
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <h3 className="m-0 text-subhead font-semibold text-ink">آخر التأكيدات</h3>
      <ul className="m-0 list-none divide-y divide-line p-0 text-caption text-ink-muted">
        {items.map((item) => (
          <li key={item.id} className="space-y-0.5 py-2 [overflow-wrap:anywhere]">
            <div>
              <span className="font-semibold text-ink"><bdi dir="ltr">{item.phoneMasked}</bdi></span>
              {item.evidenceNote ? ` · ${item.evidenceNote}` : ''}
            </div>
            <div>
              <bdi dir="ltr">{item.challengeId}</bdi> · {formatPalestineDateTime(item.confirmedAt)}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PhoneConfirmationCard({ userId }: { userId: string | null }) {
  const form = usePhoneConfirmation();
  const { data: recent } = useQuery({
    queryKey: [...queryKeys.adminPhoneConfirmations(), userId],
    queryFn: fetchAdminPhoneConfirmations,
  });

  return (
    <Card id="queue-phones" aria-labelledby="queue-phones-title" className="min-w-0 scroll-mt-28 space-y-4">
      <h2 id="queue-phones-title" className="m-0 text-heading font-semibold text-ink">
        تأكيد أرقام الهواتف
      </h2>
      <ConfirmationForm form={form} />

      {form.notice && <NoticeBanner>{form.notice}</NoticeBanner>}
      <ErrorBanner message={form.confirm.error?.message} />

      {recent && recent.items.length > 0 && <RecentConfirmations items={recent.items} />}
    </Card>
  );
}
