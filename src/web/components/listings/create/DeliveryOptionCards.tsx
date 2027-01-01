import { Store, Truck } from 'lucide-react';
import type { FulfillmentOption } from '@domain/listings/rules';
import { QuestionGroup } from '@web/components/listings/create/QuestionGroup';

const OPTIONS = [
  { id: 'shop_pickup', label: 'استلام من المحل في جنين', note: 'تُسلّمها للمحل بجنين · مجاني للمشتري', icon: Store },
  { id: 'courier_delivery', label: 'توصيل عبر شركة معتمدة', note: 'يستلمها المندوب منك · الأجرة على المشتري', icon: Truck },
] as const;

/** Two selectable cards; sellers may enable one or both options. */
export function DeliveryOptionCards({
  value,
  error,
  onChange,
}: {
  value: FulfillmentOption[];
  error?: string;
  onChange: (next: FulfillmentOption[]) => void;
}) {
  return (
    <QuestionGroup legend="طرق التسليم" isRequired legendClass="text-subhead font-medium" error={error}>
      <p className="text-caption text-ink-muted">يمكنك تفعيل الخيارين معاً ليختار المشتري الأنسب عند الطلب.</p>
      <div className="grid grid-cols-1 gap-group sm:grid-cols-2">
        {OPTIONS.map((option) => {
          const checked = value.includes(option.id);
          const Icon = option.icon;
          return (
            <label
              key={option.id}
              className={`flex min-h-14 cursor-pointer items-center gap-group rounded-tile px-card-pad py-tile-pad transition-[background-color,box-shadow] duration-150 ${
                checked ? 'bg-surface ring-2 ring-brand' : 'bg-surface ring-1 ring-line hover:bg-sunken'
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onChange(checked ? value.filter((x) => x !== option.id) : [...value, option.id])}
                className="size-5 shrink-0 accent-brand"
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
    </QuestionGroup>
  );
}
