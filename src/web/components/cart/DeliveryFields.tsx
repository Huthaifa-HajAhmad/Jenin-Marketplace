import type { DeliveryDetailsInput } from '@shared/contracts/shop';
import type { DeliveryErrors } from '@web/components/cart/delivery-form';
import { TownField } from '@web/components/listings/create/TownField';
import { Field, Input } from '@web/components/ui';

/** Where the parcel goes: the town, the street with a landmark, and another number when needed. */
export function DeliveryFields({ value, errors, focusLandmark, requirePhone = false, onChange }: {
  value: DeliveryDetailsInput;
  errors: DeliveryErrors;
  focusLandmark: boolean;
  requirePhone?: boolean;
  onChange: (value: DeliveryDetailsInput) => void;
}) {
  const patch = (change: Partial<DeliveryDetailsInput>) => onChange({ ...value, ...change });
  return (
    <fieldset className="space-y-3 border-0 p-0">
      <legend className="text-subhead font-semibold text-ink">عنوان التوصيل</legend>
      <TownField area={value.town} error={errors.town} onChange={(town) => patch({ town })} />
      <Field isRequired label="الشارع وأقرب معلم" error={errors.landmark}>
        {(control) => (
          <Input
            {...control}
            autoFocus={focusLandmark}
            autoComplete="street-address"
            maxLength={200}
            value={value.landmark}
            onChange={(e) => patch({ landmark: e.target.value })}
          />
        )}
      </Field>
      <Field isRequired={requirePhone} label={requirePhone ? 'رقم الهاتف للتوصيل' : 'رقم آخر للاتصال (اختياري)'} error={errors.phone}>
        {(control) => (
          <Input {...control} type="tel" dir="ltr" inputMode="tel" maxLength={40} value={value.phone} onChange={(e) => patch({ phone: e.target.value })} />
        )}
      </Field>
    </fieldset>
  );
}
