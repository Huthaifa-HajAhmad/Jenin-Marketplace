import type { RefObject } from 'react';
import { cn } from '@web/lib/cn';
import { normalizeDigits } from '@web/lib/formatters';

export const CODE_LENGTH = 6;

/** The first six digits of what was typed or pasted, so "123 456", "١٢٣-٤٥٦" and a whole message all work. */
const codeDigits = (value: string) => normalizeDigits(value).replace(/\D/g, '').slice(0, CODE_LENGTH);

function CodeCell({ digit, isNext, isInvalid }: { digit: string; isNext: boolean; isInvalid: boolean }) {
  return (
    <span
      data-slot="code-cell"
      className={cn(
        'grid h-16 min-w-0 flex-1 place-items-center rounded-tile bg-surface text-[1.75rem] font-semibold tabular-nums ring-1 ring-inset ring-line-strong transition-[box-shadow] duration-150',
        isNext && !isInvalid && 'group-focus-within:ring-2 group-focus-within:ring-brand',
        isInvalid && 'text-danger ring-2 ring-danger',
      )}
    >
      {digit && <span className="motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-75 motion-safe:duration-150">{digit}</span>}
    </span>
  );
}

/**
 * Six boxes for the one-time code. They are only a picture: one real, see-through field lies on
 * top of them, so pasting, the phone's code suggestion and screen readers all work as usual.
 * In the high-contrast mode of Windows the browser shows the field's own text, so the boxes step aside.
 */
export function CodeInput({ id, inputRef, value, isInvalid, onChange }: {
  id: string;
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  isInvalid: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div dir="ltr" className="group relative mt-6">
      <div aria-hidden="true" className="flex gap-2 forced-colors:hidden">
        {Array.from({ length: CODE_LENGTH }, (_, i) => (
          <CodeCell key={i} digit={value.charAt(i)} isNext={i === Math.min(value.length, CODE_LENGTH - 1)} isInvalid={isInvalid} />
        ))}
      </div>
      <input
        id={id}
        ref={inputRef}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-invalid={isInvalid || undefined}
        value={value}
        onChange={(e) => onChange(codeDigits(e.target.value))}
        // The box being filled carries the focus ring, so the field does not draw a second one.
        className="absolute inset-0 size-full not-forced-colors:outline-none! rounded-tile bg-transparent text-center text-transparent caret-transparent selection:bg-transparent selection:text-transparent forced-colors:static forced-colors:h-16 forced-colors:border"
      />
    </div>
  );
}
