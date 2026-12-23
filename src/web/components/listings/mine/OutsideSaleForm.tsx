import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Notice, errorText } from '@web/components/listings/Notice';
import { Button, Field, Select } from '@web/components/ui';
import { recordOutsideSale, type SellerOwnListingDto } from '@web/lib/api';
import { invalidateAfterListingMutation } from '@web/lib/query-keys';

type Variant = NonNullable<SellerOwnListingDto['variants']>[number];

/** Confirms a sale made outside the app: pick the size and how many pieces left the stock. */
export function OutsideSaleForm({ variants, onClose }: { variants: Variant[]; onClose: () => void }) {
  const client = useQueryClient();
  const sellable = variants.filter((v) => v.availableStock > 0);
  const [variantId, setVariantId] = useState(sellable[0]?.id ?? '');
  const [quantity, setQuantity] = useState('1');
  const variant = sellable.find((v) => v.id === variantId);
  const count = Number(quantity);
  const record = useMutation({
    mutationFn: () => recordOutsideSale(variantId, count),
    onSuccess: () => {
      onClose();
      return invalidateAfterListingMutation(client);
    },
  });
  const error = errorText(record.error);

  if (!variant) return <p className="m-0 text-caption text-ink-muted">لا توجد كمية متاحة للخصم.</p>;
  const quantities = Array.from({ length: variant.availableStock }, (_, i) => String(i + 1));

  return (
    <div className="space-y-4 border-t border-line pt-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {sellable.length > 1 && (
          <Field label="المقاس">
            {(control) => (
              <Select {...control} value={variantId} onChange={(e) => { setVariantId(e.target.value); setQuantity('1'); }}>
                {sellable.map((v) => (
                  <option key={v.id} value={v.id}>{`\u2066${v.sizeLabel}\u2069 · ${v.colorAr}`}</option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="الكمية المباعة">
          {(control) => (
            <Select {...control} value={quantity} onChange={(e) => setQuantity(e.target.value)}>
              {quantities.map((q) => <option key={q} value={q}>{q}</option>)}
            </Select>
          )}
        </Field>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <Button disabled={record.isPending} onClick={() => record.mutate()}>تأكيد البيع</Button>
        <Button variant="secondary" disabled={record.isPending} onClick={onClose}>تراجع</Button>
      </div>
    </div>
  );
}
