import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { CONTROL_CLASS } from '@web/components/ui/Field';
import {
  collectOptions,
  firstEnabledIndex,
  lastEnabledIndex,
  type SelectChangeEvent,
  type SelectProps,
} from '@web/components/ui/select-options';
import { cn } from '@web/lib/cn';

export type { SelectChangeEvent, SelectProps };

/**
 * Themed Levantine combobox + Radix Popover listbox replacing native OS option popups.
 * Participates in HTML forms via a visually hidden native `<select>` when `name` or `required` is set.
 */
export function Select({
  className = '',
  wrapperClassName = '',
  children,
  value,
  defaultValue,
  onChange,
  onValueChange,
  disabled = false,
  id,
  name,
  required,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}: SelectProps) {
  const options = collectOptions(children);
  const fallbackId = useId();
  const triggerId = id ?? fallbackId;
  const listboxId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string>(() =>
    String(defaultValue ?? options[0]?.value ?? ''),
  );
  const selectedValue = isControlled ? String(value) : internalValue;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const restoreFocusRef = useRef(false);

  const selectedIndex = options.findIndex((o) => o.value === selectedValue);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : options[0];

  const commitSelection = (nextValue: string) => {
    if (nextValue === selectedValue) return;
    if (!isControlled) setInternalValue(nextValue);
    onValueChange?.(nextValue);
    const target = { value: nextValue, name };
    onChange?.({ target, currentTarget: target });
  };

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    listRef.current?.children[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeIndex]);

  const openMenu = () => {
    if (disabled || options.length === 0) return;
    const initial = selectedIndex >= 0 && !options[selectedIndex]?.disabled
      ? selectedIndex
      : firstEnabledIndex(options);
    restoreFocusRef.current = false;
    setActiveIndex(initial);
    setOpen(true);
  };

  const moveActive = (delta: 1 | -1) => {
    if (options.length === 0) return;
    let next = activeIndex < 0 ? Math.max(0, firstEnabledIndex(options)) : activeIndex;
    for (let i = 0; i < options.length; i += 1) {
      next = (next + delta + options.length) % options.length;
      if (!options[next]?.disabled) {
        setActiveIndex(next);
        return;
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Tab' && open) {
      restoreFocusRef.current = false;
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) openMenu();
      else moveActive(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Home' && open) {
      event.preventDefault();
      setActiveIndex(firstEnabledIndex(options));
      return;
    }
    if (event.key === 'End' && open) {
      event.preventDefault();
      setActiveIndex(lastEnabledIndex(options));
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        const picked = options[activeIndex];
        if (picked && !picked.disabled) {
          restoreFocusRef.current = true;
          commitSelection(picked.value);
          setOpen(false);
        }
      }
    }
  };

  const optionItems = options.map((opt, idx) => {
    const isSelected = opt.value === selectedValue;
    const isActive = idx === activeIndex;
    return (
      <li
        key={opt.value}
        id={`${listboxId}-opt-${idx}`}
        role="option"
        data-value={opt.value}
        aria-selected={isSelected}
        aria-disabled={opt.disabled || undefined}
        onMouseDown={(e) => e.preventDefault()}
        onMouseEnter={() => !opt.disabled && setActiveIndex(idx)}
        onClick={() => {
          if (opt.disabled) return;
          restoreFocusRef.current = true;
          commitSelection(opt.value);
          setOpen(false);
        }}
        className={cn(
          'flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-control px-3 py-2 text-body transition-colors duration-100',
          isSelected ? 'bg-brand-soft font-semibold text-brand' : 'text-ink',
          isActive && !isSelected && 'bg-sunken',
          opt.disabled && 'cursor-not-allowed opacity-50',
        )}
      >
        <span className="min-w-0 flex-1">{opt.label}</span>
        {isSelected && <Check className="size-4 shrink-0 text-brand" aria-hidden="true" />}
      </li>
    );
  });

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={(next) => { if (!disabled) setOpen(next); }}>
      <PopoverPrimitive.Anchor asChild>
        <div ref={wrapperRef} className={cn('relative', wrapperClassName)}>
          {Boolean(name || required) && (
            <select
              tabIndex={-1}
              aria-hidden="true"
              name={name}
              value={selectedValue}
              required={required}
              disabled={disabled}
              onChange={(e) => commitSelection(e.target.value)}
              onInvalid={() => triggerRef.current?.focus()}
              className="pointer-events-none absolute inset-0 size-px opacity-0"
            >
              {selectedValue === '' && !options.some((o) => o.value === '') && <option value="" />}
              {options.map((opt) => (
                <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                  {typeof opt.label === 'string' || typeof opt.label === 'number' ? opt.label : opt.value}
                </option>
              ))}
            </select>
          )}
          <button
            ref={triggerRef}
            id={triggerId}
            type="button"
            role="combobox"
            value={selectedValue}
            data-value={selectedValue}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-activedescendant={open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            aria-invalid={ariaInvalid}
            aria-required={required || undefined}
            disabled={disabled}
            onClick={() => (open ? setOpen(false) : openMenu())}
            onKeyDown={onKeyDown}
            className={cn(
              'flex h-11 items-center justify-between text-start pe-10',
              CONTROL_CLASS,
              open && 'ring-2 ring-brand',
              className,
            )}
          >
            <span className="truncate">{selectedOption?.label}</span>
          </button>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted transition-transform duration-150',
              open && 'rotate-180',
            )}
          />
          {!open && (
            <ul id={listboxId} role="listbox" hidden>
              {optionItems}
            </ul>
          )}
        </div>
      </PopoverPrimitive.Anchor>
      {open && (
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            sideOffset={6}
            collisionPadding={12}
            align="start"
            onOpenAutoFocus={(e) => e.preventDefault()}
            onEscapeKeyDown={() => {
              restoreFocusRef.current = true;
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (restoreFocusRef.current) {
                restoreFocusRef.current = false;
                triggerRef.current?.focus();
              }
            }}
            onInteractOutside={(e) => {
              if (wrapperRef.current?.contains(e.target as Node)) e.preventDefault();
            }}
            className="z-60 w-(--radix-popover-trigger-width) outline-none"
          >
            <ul
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label={!ariaLabelledBy ? (ariaLabel ?? 'قائمة الخيارات') : undefined}
              aria-labelledby={ariaLabelledBy}
              className="max-h-[min(15rem,var(--radix-popover-content-available-height))] list-none overflow-y-auto rounded-tile bg-surface p-1.5 shadow-raised ring-1 ring-line"
            >
              {optionItems}
            </ul>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      )}
    </PopoverPrimitive.Root>
  );
}
