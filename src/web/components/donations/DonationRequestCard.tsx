import type { ReactNode } from 'react';
import { Gift } from 'lucide-react';
import { DONATION_STATUS_LABELS_AR, type DonationFulfillmentMethod } from '@domain/donations/rules';
import { CONDITION_META } from '@domain/listings/rules';
import type { DonationRequestForm } from '@web/components/donations/use-donation-request-form';
import { Badge, Button, Card, Field, Input, Money, Textarea } from '@web/components/ui';
import type { DonationDiscoveryItemDto } from '@web/lib/donation-api';

type FormProps = { form: DonationRequestForm };

function MethodOption({ form, method, children }: FormProps & { method: DonationFulfillmentMethod; children: ReactNode }) {
  const selected = form.effectiveMethod === method;
  return (
    <label
      className={`flex min-h-14 cursor-pointer items-start gap-2.5 rounded-tile p-3 text-body transition-colors duration-150 ${
        selected ? 'bg-donation-soft ring-2 ring-donation' : 'bg-surface ring-1 ring-inset ring-line-strong hover:bg-sunken'
      }`}
    >
      <input
        type="radio"
        name="donationFulfillment"
        value={method}
        checked={selected}
        onChange={() => form.setFulfillmentMethod(method)}
        className="mt-1 size-4 shrink-0"
      />
      <div className="space-y-0.5">{children}</div>
    </label>
  );
}

function MethodChoice({ form, deliveryFeeAgorot }: FormProps & { deliveryFeeAgorot: number }) {
  return (
    <fieldset className="space-y-2 border-0 p-0">
      <legend className="text-subhead font-semibold text-ink">اختر طريقة الاستلام</legend>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {form.supportsPickup && (
          <MethodOption form={form} method="shop_pickup">
            <div className="text-subhead font-semibold text-ink">استلام مجاني من المحل</div>
            <div className="text-caption text-donation">
              بدون رسوم (<Money agorot={0} />)
            </div>
          </MethodOption>
        )}
        {form.supportsDelivery && (
          <MethodOption form={form} method="recipient_paid_delivery">
            <div className="text-subhead font-semibold text-ink">توصيل على حساب المستلم</div>
            <div className="text-caption text-ink-muted">
              أجرة التوصيل: <Money agorot={deliveryFeeAgorot} />
            </div>
          </MethodOption>
        )}
      </div>
    </fieldset>
  );
}

function RequestForm({ form, item, isSubmitting }: FormProps & { item: DonationDiscoveryItemDto; isSubmitting: boolean }) {
  return (
    <form onSubmit={form.handleRequestSubmit} className="space-y-4 border-t border-line pt-4">
      <MethodChoice form={form} deliveryFeeAgorot={item.quotedDeliveryFeeAgorot} />
      {form.effectiveMethod === 'recipient_paid_delivery' && (
        <div className="space-y-3 rounded-tile bg-sunken p-3.5">
          <p className="text-caption text-ink-muted">
            تبقى تفاصيل العنوان ورقم الهاتف سرية لموظفي التوصيل ولا تظهر للمتبرع.
          </p>
          <Field label="منطقة التوصيل (جنين أو القرى المجاورة)">
            {(control) => (
              <Input {...control} type="text" required value={form.deliveryArea} onChange={(e) => form.setDeliveryArea(e.target.value)} />
            )}
          </Field>
          <Field label="العنوان أو أقرب معلم" hint="مثال: قرب المسجد الكبير أو دوار الداخلية">
            {(control) => (
              <Input {...control} type="text" required value={form.deliveryLandmark} onChange={(e) => form.setDeliveryLandmark(e.target.value)} />
            )}
          </Field>
          <Field label="رقم الهاتف للتوصيل">
            {(control) => (
              <Input {...control} type="tel" dir="ltr" required value={form.deliveryPhone} onChange={(e) => form.setDeliveryPhone(e.target.value)} placeholder="0599123456" />
            )}
          </Field>
        </div>
      )}
      <Field label="ملاحظة للتنسيق (اختياري)">
        {(control) => (
          <Textarea
            {...control}
            rows={2}
            value={form.noteAr}
            onChange={(e) => form.setNoteAr(e.target.value)}
            placeholder="مثلاً: الوقت المناسب للاستلام..."
          />
        )}
      </Field>
      <div className="flex flex-wrap items-center">
        <Button type="submit" disabled={isSubmitting} fullWidthOnMobile>
          {isSubmitting ? 'جارٍ الإرسال...' : 'إرسال طلب تبرع خاص'}
        </Button>
      </div>
    </form>
  );
}

/** Own donation, an open request already sent, or the request form. */
function RequestState(props: FormProps & { item: DonationDiscoveryItemDto; isSubmitting: boolean }) {
  const { item } = props;
  const openRequest = item.myRequest && (item.myRequest.status === 'pending' || item.myRequest.status === 'selected');
  if (item.isOwnListing) {
    return (
      <p className="rounded-tile bg-donation-soft p-3 text-caption font-medium text-donation">
        هذه القطعة من تبرعاتك. يمكنك مراجعة الطلبات الواردة من تبويب «تبرعاتي وطلباتي».
      </p>
    );
  }
  if (openRequest && item.myRequest) {
    return (
      <div className="rounded-tile bg-donation-soft p-3 text-caption text-donation">
        حالة طلبك الخاص: <strong>{DONATION_STATUS_LABELS_AR[item.myRequest.status]}</strong>
      </div>
    );
  }
  return <RequestForm {...props} />;
}

/** The opened donation with its private request form. */
export function DonationRequestCard({
  item,
  form,
  isSubmitting,
  onClose,
}: FormProps & { item: DonationDiscoveryItemDto; isSubmitting: boolean; onClose: () => void }) {
  return (
    <Card tier="raised" as="section" aria-label="نموذج طلب التبرع الخاص" className="space-y-4 ring-2 ring-donation/30">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="donation" icon={Gift}>
              تبرع مجاني
            </Badge>
            <Money agorot={0} className="text-caption font-semibold text-donation" />
          </div>
          <h2 className="text-heading font-bold text-ink">{item.titleAr}</h2>
          <p className="text-caption text-ink-muted">
            {CONDITION_META[item.condition]?.ar ?? item.condition} • المقاس:{' '}
            <bdi dir="ltr" className="tabular-nums">
              {item.sizeLabel}
            </bdi>{' '}
            • اللون: {item.colorAr} • {item.area}
          </p>
          <p className="text-body text-ink">{item.descriptionAr}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={onClose}>
          إغلاق
        </Button>
      </div>
      <RequestState form={form} item={item} isSubmitting={isSubmitting} />
    </Card>
  );
}
