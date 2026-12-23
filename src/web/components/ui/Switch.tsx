import { useId, type ReactNode } from 'react';

/**
 * An on/off toggle. The visible track is 28×48px, but the button around it is
 * 44×56px so it stays easy to tap.
 */
export function Switch({
  checked,
  onChange,
  disabled = false,
  id,
  label,
  labelledBy,
  describedBy,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  /** Accessible name when there is no visible label to point to. */
  label?: string;
  labelledBy?: string;
  describedBy?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group relative inline-flex h-11 w-14 shrink-0 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span
        aria-hidden="true"
        className={`relative h-7 w-12 rounded-full transition-[background-color] duration-160 ease-out-strong ${
          checked ? 'bg-ink' : 'bg-line-strong'
        }`}
      >
        <span
          className={`absolute start-0.5 top-0.5 size-6 rounded-full bg-surface shadow-segment transition-transform duration-160 ease-out-strong ${
            checked ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
}

/** A settings row: label (and optional one-line description) at the start, switch at the end. */
export function SwitchRow({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex min-h-14 items-center justify-between gap-4 py-2">
      <div className="flex min-w-0 flex-col">
        <label htmlFor={id} id={`${id}-label`} className="text-subhead font-medium text-ink">
          {label}
        </label>
        {description && (
          <p id={`${id}-description`} className="m-0 text-caption text-ink-muted">
            {description}
          </p>
        )}
      </div>
      <Switch
        id={id}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        labelledBy={`${id}-label`}
        describedBy={description ? `${id}-description` : undefined}
      />
    </div>
  );
}
