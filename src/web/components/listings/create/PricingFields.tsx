import type { DraftErrors } from '@web/components/listings/create/draft-errors';
import type { DraftPatch, ListingDraft } from '@web/components/listings/create/listing-draft';
import { Field, Input, SwitchRow } from '@web/components/ui';

const Shekel = () => <bdi dir="ltr">₪</bdi>;

function EstimatedValueField({ draft, patch, error }: { draft: ListingDraft; patch: DraftPatch; error?: string }) {
  return (
    <Field label={<>القيمة التقديرية (<Shekel />)</>} hint={<>الحد الأدنى <bdi dir="ltr">₪30</bdi>. فارغ = سعر البيع.</>} error={error}>
      {(control) => (
        <Input {...control} inputMode="decimal" value={draft.estimatedValueInput} onChange={(e) => patch({ estimatedValueInput: e.target.value })} />
      )}
    </Field>
  );
}

/** The offers switch; advanced listings may also set a hidden lowest acceptable price. */
function NegotiationFields({ draft, patch }: { draft: ListingDraft; patch: DraftPatch }) {
  return (
    <div className="sm:col-span-2">
      <SwitchRow label="يقبل عروض الأسعار" checked={draft.isNegotiable} onChange={(isNegotiable) => patch({ isNegotiable })} />
      {draft.isNegotiable && draft.editorMode === 'advanced' && (
        <Field label="أدنى سعر تقبله" hint="لا يظهر للمشترين." className="sm:max-w-xs">
          {(control) => (
            <Input {...control} inputMode="decimal" value={draft.privateMinInput} onChange={(e) => patch({ privateMinInput: e.target.value })} placeholder="مثال: 150" />
          )}
        </Field>
      )}
    </div>
  );
}

/**
 * Price inputs. The price error waits until the seller has typed or left the
 * field, so an untouched form never opens with a red message.
 */
export function PricingFields({
  draft,
  patch,
  errors,
  onPriceTouched,
}: {
  draft: ListingDraft;
  patch: DraftPatch;
  errors: DraftErrors;
  onPriceTouched: () => void;
}) {
  const isMerchant = draft.sellerChannel === 'merchant';
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {isMerchant && (
        <Field label={<>السعر الأصلي في المحل (<Shekel />)</>} error={errors.regularPrice}>
          {(control) => (
            <Input {...control} inputMode="decimal" required value={draft.regularPriceInput} onChange={(e) => patch({ regularPriceInput: e.target.value })} placeholder="مثال: 200" />
          )}
        </Field>
      )}

      <Field
        label={<>{isMerchant ? 'سعر العرض بعد الخصم' : 'سعر البيع'} (<Shekel />)</>}
        error={errors.price}
      >
        {(control) => (
          <Input
            {...control}
            inputMode="decimal"
            required
            value={draft.priceInput}
            onChange={(e) => {
              patch({ priceInput: e.target.value });
              onPriceTouched();
            }}
            onBlur={onPriceTouched}
            placeholder="مثال: 170"
          />
        )}
      </Field>

      {draft.serviceMode === 'managed' && <EstimatedValueField draft={draft} patch={patch} error={errors.estimatedValue} />}

      <NegotiationFields draft={draft} patch={patch} />
    </div>
  );
}
