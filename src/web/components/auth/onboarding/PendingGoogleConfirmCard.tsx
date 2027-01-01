import { GoogleMark } from '@web/components/auth/GoogleAccess';
import type { PendingGoogleState } from '@web/lib/http';

/** Unchecked opt-in confirmation showing the exact pending Google identity before linking it. */
export function PendingGoogleConfirmCard({
  pendingGoogle,
  checked,
  onChange,
  onCancel,
  checkboxLabel = 'ربط حساب Google هذا بحسابي',
}: {
  pendingGoogle: PendingGoogleState;
  checked: boolean;
  onChange: (checked: boolean) => void;
  onCancel?: () => void;
  checkboxLabel?: string;
}) {
  return (
    <div role="status" className="mt-4 space-y-2 rounded-tile bg-brand-soft/75 p-3.5 ring-1 ring-inset ring-brand-line">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-caption font-semibold text-brand">
          <GoogleMark className="size-4 shrink-0" />
          <span>حساب Google بانتظار التأكيد</span>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 shrink-0 text-caption font-semibold text-ink underline underline-offset-4 lg:min-h-0"
          >
            إلغاء
          </button>
        )}
      </div>
      <p className="truncate text-caption font-medium text-ink">
        <bdi dir="ltr">{pendingGoogle.label ?? 'حساب Google'}</bdi>
      </p>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-caption text-ink">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="size-5 shrink-0 accent-brand"
        />
        {checkboxLabel}
      </label>
    </div>
  );
}
