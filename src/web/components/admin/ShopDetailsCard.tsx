import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ShopDetails, ShopDetailsInput } from '@shared/contracts/shop';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { focusFirstInvalid } from '@web/components/listings/create/draft-errors';
import { ShopInfo } from '@web/components/shop/ShopInfo';
import { Button, Card, Field, Input } from '@web/components/ui';
import { queryKeys } from '@web/lib/query-keys';
import { saveShopDetails, useShop } from '@web/lib/shop-api';

type FormValues = Record<keyof ShopDetailsInput, string>;

interface FieldSpec {
  name: keyof ShopDetailsInput;
  label: string;
  maxLength: number;
  /** Shown when a required answer is shorter than the server accepts. */
  required?: { min: number; error: string };
  isLtr?: boolean;
}

const FIELDS: readonly FieldSpec[] = [
  { name: 'name', label: 'اسم المحل', maxLength: 60, required: { min: 2, error: 'اكتب اسم المحل.' } },
  { name: 'address', label: 'العنوان', maxLength: 200, required: { min: 5, error: 'اكتب عنوان المحل.' } },
  { name: 'hours', label: 'ساعات الدوام', maxLength: 200, required: { min: 3, error: 'اكتب ساعات الدوام.' } },
  { name: 'phone', label: 'رقم الاتصال (اختياري)', maxLength: 40, isLtr: true },
  { name: 'whatsapp', label: 'رقم واتساب (اختياري)', maxLength: 40, isLtr: true },
  { name: 'mapUrl', label: 'رابط الخريطة (اختياري)', maxLength: 500, isLtr: true },
];

function errorOf({ name, required }: FieldSpec, values: FormValues): string | undefined {
  return required && values[name].trim().length < required.min ? required.error : undefined;
}

function initialValues(shop: ShopDetails | null): FormValues {
  return {
    name: shop?.name ?? '', address: shop?.address ?? '', hours: shop?.hours ?? '',
    phone: shop?.phone ?? '', whatsapp: shop?.whatsapp ?? '', mapUrl: shop?.mapUrl ?? '',
  };
}

function ShopForm({ shop, onSaved }: { shop: ShopDetails | null; onSaved: () => void }) {
  const qc = useQueryClient();
  const [values, setValues] = useState(() => initialValues(shop));
  const [attempted, setAttempted] = useState(false);
  const save = useMutation({
    mutationFn: () => saveShopDetails(values),
    onSuccess: (saved) => {
      qc.setQueryData(queryKeys.shop(), saved);
      onSaved();
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setAttempted(true);
    if (FIELDS.some((field) => errorOf(field, values))) window.setTimeout(() => focusFirstInvalid(form));
    else save.mutate();
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-4">
      {FIELDS.map((field) => (
        <Field key={field.name} isRequired={Boolean(field.required)} label={field.label} error={attempted ? errorOf(field, values) : undefined}>
          {(control) => (
            <Input
              {...control}
              dir={field.isLtr ? 'ltr' : undefined}
              maxLength={field.maxLength}
              value={values[field.name]}
              onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
            />
          )}
        </Field>
      ))}
      <ErrorBanner message={save.error?.message} />
      <Button type="submit" disabled={save.isPending} fullWidthOnMobile>
        {save.isPending ? 'جارٍ الحفظ…' : 'حفظ بيانات المحل'}
      </Button>
    </form>
  );
}

/** The shop's address, hours and numbers, which buyers see at checkout, on pickups and in help. Admin only. */
export function ShopDetailsCard() {
  const { shop, isLoaded } = useShop();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  if (!isLoaded) return null;
  return (
    <Card id="shop-details" aria-labelledby="shop-details-title" className="scroll-mt-28 space-y-4">
      <h2 id="shop-details-title" className="text-heading font-semibold text-ink">بيانات المحل</h2>
      {!shop && <p className="text-subhead font-medium text-accent">أضف العنوان وساعات الدوام ليعرف المشترون أين يستلمون.</p>}
      {saved && !editing && <NoticeBanner>تم حفظ بيانات المحل.</NoticeBanner>}
      {shop && !editing ? (
        <>
          <p className="text-subhead font-semibold text-ink"><bdi>{shop.name}</bdi></p>
          <ShopInfo shop={shop} />
          <Button variant="secondary" onClick={() => setEditing(true)} fullWidthOnMobile>تعديل بيانات المحل</Button>
        </>
      ) : (
        <ShopForm shop={shop} onSaved={() => { setSaved(true); setEditing(false); }} />
      )}
    </Card>
  );
}
