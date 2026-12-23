import { Store, Truck } from 'lucide-react';
import type { FulfillmentOption } from '@domain/listings/rules';

const OPTIONS = [
  { id: 'shop_pickup', label: 'استلام من المحل في جنين', note: 'مجاني للمشتري', icon: Store },
  { id: 'courier_delivery', label: 'توصيل عبر شركة معتمدة', note: 'أجرة التوصيل على المشتري', icon: Truck },
] as const;

/** Two selectable cards; at least one delivery way is required by the server. */
export function DeliveryOptionCards({
  value,
  onChange,
}: {
  value: FulfillmentOption[];
  onChange: (next: FulfillmentOption[]) => void;
}) {
  return (
    <fieldset className="m-0 space-y-2 border-0 p-0">
      <legend className="mb-2 text-subhead font-medium text-ink">طرق التسليم</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {OPTIONS.map((option) => {
          const checked = value.includes(option.id);
          const Icon = option.icon;
          return (
            <label
              key={option.id}
              className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-tile px-4 py-3 transition-[background-color,box-shadow] duration-150 ${
                checked ? 'bg-surface ring-2 ring-ink' : 'bg-surface ring-1 ring-line hover:bg-sunken'
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onChange(checked ? value.filter((x) => x !== option.id) : [...value, option.id])}
                className="size-5 shrink-0 accent-ink"
              />
              <Icon className="size-5 shrink-0 text-brand" aria-hidden="true" />
              <span className="flex flex-col">
                <span className="text-subhead font-medium text-ink">{option.label}</span>
                <span className="text-caption text-ink-muted">{option.note}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
