import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { CONTROL_CLASS } from '@web/components/ui/Field';
import { cn } from '@web/lib/cn';

interface SelectOption {
  value: string;
  label: ReactNode;
  disabled: boolean;
}

function collectOptions(children: ReactNode, out: SelectOption[] = []): SelectOption[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      collectOptions((child.props as { children?: ReactNode }).children, out);
      return;
    }
    if (child.type === 'option') {
      const props = child.props as ComponentProps<'option'>;
      out.push({
        value: props.value !== undefined ? String(props.value) : String(props.children ?? ''),
        label: props.children,
        disabled: Boolean(props.disabled),
      });
      return;
    }
    const nested = (child as ReactElement<{ children?: ReactNode }>).props?.children;
    if (nested) collectOptions(nested, out);
  });
  return out;
}

/**
 * Themed Levantine combobox + listbox dropdown replacing native OS option popups.
 * Preserves the standard `<Select value onChange><option .../></Select>` API.
 */
export function Select({
  className = '',
  wrapperClassName = '',
  children,
  value,
  defaultValue,
  onChange,
  disabled = false,
  id,
  name,
  required,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}: ComponentProps<'select'> & { wrapperClassName?: string }) {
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
  const [openUp, setOpenUp] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const onChangeRef = useRef(onChange);
  const isControlledRef = useRef(isControlled);
  onChangeRef.current = onChange;
  isControlledRef.current = isControlled;

  const selectedIndex = options.findIndex((o) => o.value === selectedValue);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : options[0];

  const emitChange = (nextValue: string) => {
    if (!isControlledRef.current) setInternalValue(nextValue);
    const el = triggerRef.current;
    if (el) el.value = nextValue;
    const syntheticTarget = Object.assign(el ?? { value: nextValue }, { value: nextValue }) as unknown as EventTarget & HTMLSelectElement;
    onChangeRef.current?.({
      target: syntheticTarget,
      currentTarget: syntheticTarget,
    } as ChangeEvent<HTMLSelectElement>);
  };

  useEffect(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    btn.value = selectedValue;
  }, [selectedValue]);

  // Support fireEvent.change(el, { target: { value } }) in tests seamlessly.
  useEffect(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const handleNativeChange = () => emitChange(btn.value);
    btn.addEventListener('change', handleNativeChange);
    return () => btn.removeEventListener('change', handleNativeChange);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onEscape, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onEscape, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    listRef.current?.children[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeIndex]);

  const openMenu = (startAt?: number) => {
    if (disabled || options.length === 0) return;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenUp(spaceBelow < 240 && rect.top > spaceBelow);
    }
    setActiveIndex(startAt ?? (selectedIndex >= 0 ? selectedIndex : 0));
    setOpen(true);
  };

  const moveActive = (delta: 1 | -1) => {
    if (options.length === 0) return;
    let next = activeIndex < 0 ? (selectedIndex >= 0 ? selectedIndex : 0) : activeIndex;
    for (let i = 0; i < options.length; i += 1) {
      next = (next + delta + options.length) % options.length;
      if (!options[next]?.disabled) {
        setActiveIndex(next);
        return;
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key === 'Tab' && open) {
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        moveActive(event.key === 'ArrowDown' ? 1 : -1);
      }
      return;
    }
    if (event.key === 'Home' && open) {
      event.preventDefault();
      setActiveIndex(options.findIndex((o) => !o.disabled));
      return;
    }
    if (event.key === 'End' && open) {
      event.preventDefault();
      for (let i = options.length - 1; i >= 0; i -= 1) {
        if (!options[i]?.disabled) {
          setActiveIndex(i);
          break;
        }
      }
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        const picked = options[activeIndex];
        if (picked && !picked.disabled) {
          emitChange(picked.value);
          setOpen(false);
        }
      }
    }
  };

  return (
    <div ref={wrapperRef} className={cn('relative', wrapperClassName)}>
      {name && <input type="hidden" name={name} value={selectedValue} required={required} />}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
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
      <ul
        ref={listRef}
        id={listboxId}
        role="listbox"
        hidden={!open}
        aria-label={open && !ariaLabelledBy ? (ariaLabel ?? 'قائمة الخيارات') : undefined}
        aria-labelledby={open ? ariaLabelledBy : undefined}
        className={cn(
          'absolute inset-x-0 z-50 max-h-60 list-none overflow-y-auto rounded-tile bg-surface p-1.5 shadow-raised ring-1 ring-line',
          openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5',
        )}
      >
        {options.map((opt, idx) => {
          const isSelected = opt.value === selectedValue;
          const isActive = idx === activeIndex;
          return (
            <li
              key={opt.value}
              id={`${listboxId}-opt-${idx}`}
              role="option"
              aria-selected={isSelected}
              aria-disabled={opt.disabled || undefined}
              onMouseEnter={() => !opt.disabled && setActiveIndex(idx)}
              onClick={() => {
                if (opt.disabled) return;
                emitChange(opt.value);
                setOpen(false);
                triggerRef.current?.focus();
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
        })}
      </ul>
    </div>
  );
}
