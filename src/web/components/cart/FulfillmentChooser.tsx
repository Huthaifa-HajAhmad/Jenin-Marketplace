import type { ReactNode } from 'react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { Button, Money } from '@web/components/ui';
import { FULFILLMENT_LABELS_AR } from '@web/lib/formatters';

export type FulfillmentMethod = 'shop_pickup' | 'hub_delivery' | 'direct_courier';

export interface MethodSupport {
  supported: boolean;
  /** Short reason shown under an option that cannot be chosen. */
  reason?: string;
}

const METHODS: readonly FulfillmentMethod[] = ['shop_pickup', 'hub_delivery', 'direct_courier'];

function methodNote(method: FulfillmentMethod, feeAgorot: number, shopAddress: string | null): ReactNode {
  if (method === 'hub_delivery') return <><Money agorot={feeAgorot} /> للطرد المجمّع</>;
  if (method === 'direct_courier') return <><Money agorot={feeAgorot} /> لكل طلب</>;
  return shopAddress && <bdi>{shopAddress}</bdi>;
}

function MethodOption({ method, support: { supported, reason }, checked, parcelFeeAgorot, shopAddress, onChange }: {
  method: FulfillmentMethod;
  support: MethodSupport;
  checked: boolean;
  parcelFeeAgorot: number;
  shopAddress: string | null;
  onChange: (method: FulfillmentMethod) => void;
}) {
  return (
    <label
      className={`flex min-h-14 items-start gap-3 rounded-tile bg-sunken p-3 has-[:checked]:bg-surface has-[:checked]:ring-2 has-[:checked]:ring-brand ${
        supported ? 'cursor-pointer' : 'cursor-not-allowed'
      }`}
    >
      <input
        type="radio"
        name="fulfillment"
        className="mt-0.5 size-5 shrink-0 accent-brand"
        checked={checked}
        disabled={!supported}
        onChange={() => onChange(method)}
      />
      <span className="min-w-0 space-y-0.5">
        <span className={`block text-subhead font-medium ${supported ? 'text-ink' : 'text-ink-muted'}`}>
          {FULFILLMENT_LABELS_AR[method]}
        </span>
        {supported ? (
          <span className="block text-caption text-ink-muted">{methodNote(method, parcelFeeAgorot, shopAddress)}</span>
        ) : (
          <span className="block text-caption text-accent">{reason}</span>
        )}
      </span>
    </label>
  );
}

/** Radio cards for how the buyer receives the order; options the cart cannot use stay visible but disabled. */
export function FulfillmentChooser({
  value,
  onChange,
  support,
  methods = METHODS,
  parcelFeeAgorot,
  shopAddress,
  canStart,
  isStarting,
  startError,
  onStart,
  summary,
}: {
  value: FulfillmentMethod;
  onChange: (method: FulfillmentMethod) => void;
  support: Record<FulfillmentMethod, MethodSupport>;
  methods?: readonly FulfillmentMethod[];
  parcelFeeAgorot: number;
  shopAddress: string | null;
  canStart: boolean;
  isStarting: boolean;
  startError: string | undefined;
  onStart: () => void;
  /** The cost with the chosen method, shown just above the button. */
  summary: ReactNode;
}) {
  return (
    <fieldset className="space-y-3 border-0 p-0">
      <legend className="text-subhead font-semibold text-ink">طريقة الاستلام</legend>
      <div className="grid gap-2">
        {methods.map((method) => (
          <MethodOption
            key={method}
            method={method}
            support={support[method]}
            checked={value === method}
            parcelFeeAgorot={parcelFeeAgorot}
            shopAddress={shopAddress}
            onChange={onChange}
          />
        ))}
      </div>
      {summary}
      <ErrorBanner message={startError} />
      <Button disabled={!canStart || isStarting} onClick={onStart} className="w-full">
        حجز القطع لمدة 10 دقائق لإتمام الطلب
      </Button>
    </fieldset>
  );
}
