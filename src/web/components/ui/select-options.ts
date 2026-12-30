import {
  Children,
  Fragment,
  isValidElement,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react';

export interface SelectOption {
  value: string;
  label: ReactNode;
  disabled: boolean;
}

export interface SelectChangeEvent {
  target: { value: string; name?: string };
  currentTarget: { value: string; name?: string };
}

export interface SelectProps {
  id?: string;
  name?: string;
  value?: string | number;
  defaultValue?: string | number;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  wrapperClassName?: string;
  children?: ReactNode;
  onChange?: (event: SelectChangeEvent) => void;
  onValueChange?: (value: string) => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
}

export function collectOptions(children: ReactNode, out: SelectOption[] = []): SelectOption[] {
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

export function firstEnabledIndex(options: readonly SelectOption[]): number {
  return options.findIndex((o) => !o.disabled);
}

export function lastEnabledIndex(options: readonly SelectOption[]): number {
  for (let i = options.length - 1; i >= 0; i -= 1) {
    if (!options[i]?.disabled) return i;
  }
  return -1;
}
