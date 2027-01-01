import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '@web/lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  tabId?: string;
  panelId?: string;
}

const APPEARANCE = {
  track: {
    frame: 'gap-tight rounded-tile bg-sunken p-tight',
    segmentShape: 'rounded-control px-related sm:px-group',
    selectedLook: 'bg-surface font-semibold text-brand shadow-segment',
    restingLook: 'font-medium text-ink-muted hover:text-ink',
  },
  chips: {
    frame: 'gap-related',
    segmentShape: 'rounded-full px-cluster',
    selectedLook: 'bg-brand font-semibold text-canvas',
    restingLook: 'bg-surface font-medium text-ink-muted ring-1 ring-inset ring-line hover:text-ink hover:ring-line-strong',
  },
} as const;

/** The tab a Home, End or arrow key moves to, skipping disabled tabs; undefined for any other key. */
function tabForKey<T extends string>(options: readonly SegmentedOption<T>[], value: T | null, key: string, isRtl: boolean) {
  const enabled = options.filter((option) => !option.disabled);
  if (enabled.length === 0) return undefined;
  if (key === 'Home') return enabled[0];
  if (key === 'End') return enabled[enabled.length - 1];
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return undefined;
  const current = enabled.findIndex((option) => option.value === value);
  const step = (key === 'ArrowLeft') === isRtl ? 1 : -1;
  return enabled[(current + step + enabled.length) % enabled.length];
}

export interface SegmentedProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  /** The chosen option; null while a "toggle" question has no answer yet. */
  value: T | null;
  onChange: (value: T) => void;
  /** Accessible name of the whole control. */
  label: string;
  mode?: 'tabs' | 'toggle';
  fullWidth?: boolean;
  /** "track": segments on a sunken track (forms, settings). "chips": separate pills that scroll sideways (browsing). */
  appearance?: keyof typeof APPEARANCE;
  className?: string;
}

function SegmentButton<T extends string>({
  option,
  selected,
  isTabs,
  appearance,
  canWrap,
  onSelect,
}: {
  option: SegmentedOption<T>;
  selected: boolean;
  isTabs: boolean;
  appearance: keyof typeof APPEARANCE;
  canWrap: boolean;
  onSelect: (value: T) => void;
}) {
  const { segmentShape, selectedLook, restingLook } = APPEARANCE[appearance];
  return (
    <button
      type="button"
      id={isTabs ? option.tabId : undefined}
      data-value={option.value}
      role={isTabs ? 'tab' : undefined}
      aria-selected={isTabs ? selected : undefined}
      aria-controls={isTabs ? option.panelId : undefined}
      aria-pressed={isTabs ? undefined : selected}
      tabIndex={isTabs && !selected ? -1 : undefined}
      disabled={option.disabled}
      onClick={() => onSelect(option.value)}
      className={`inline-flex min-h-10 items-center justify-center gap-related ${segmentShape} text-subhead ${canWrap ? 'min-w-0 py-tight leading-tight' : 'shrink-0 whitespace-nowrap'} transition-[background-color,box-shadow,border-color,color,scale] duration-150 motion-safe:enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${
        selected ? selectedLook : restingLook
      }`}
    >
      {option.icon}
      <span>{option.label}</span>
    </button>
  );
}

/**
 * One selected style everywhere: a sunken track with the chosen segment lifted onto white.
 * mode "tabs" uses the ARIA tab pattern (arrow keys move between segments);
 * mode "toggle" is a group of pressed/unpressed buttons, for filters and form choices.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  mode = 'toggle',
  fullWidth = false,
  appearance = 'track',
  className = '',
}: SegmentedProps<T>) {
  const isTabs = mode === 'tabs';

  function moveSelection(event: KeyboardEvent<HTMLDivElement>) {
    if (!isTabs) return;
    // In right-to-left layouts the left arrow points to the next segment.
    const isRtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const next = tabForKey(options, value, event.key, isRtl);
    if (!next) return;
    event.preventDefault();
    onChange(next.value);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
  }

  const layout = fullWidth
    ? 'grid w-full auto-cols-fr grid-flow-col'
    : 'inline-flex max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';
  return (
    <div
      role={isTabs ? 'tablist' : 'group'}
      aria-label={label}
      onKeyDown={moveSelection}
      className={cn(layout, APPEARANCE[appearance].frame, className)}
    >
      {options.map((option) => (
        <SegmentButton key={option.value} option={option} selected={option.value === value} isTabs={isTabs} appearance={appearance} canWrap={fullWidth} onSelect={onChange} />
      ))}
    </div>
  );
}
