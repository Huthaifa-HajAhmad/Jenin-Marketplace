import type { ComponentProps } from 'react';
import { cn } from '@web/lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'tonal' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

export interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Turns off the press-down scale, for buttons that move or resize anyway. */
  isStatic?: boolean;
  /** Full width below 640px, natural width and start-aligned from 640px up. */
  fullWidthOnMobile?: boolean;
  className?: string;
}

const BASE =
  'inline-flex max-w-full items-center justify-center gap-2 rounded-full text-center font-semibold leading-tight no-underline select-none ' +
  'transition-[scale,background-color,box-shadow,color] duration-150 active:duration-100 ease-out-strong ' +
  'disabled:cursor-not-allowed disabled:bg-sunken disabled:text-ink-muted disabled:shadow-none disabled:ring-0 ' +
  'aria-disabled:cursor-not-allowed aria-disabled:bg-sunken aria-disabled:text-ink-muted aria-disabled:shadow-none aria-disabled:ring-0';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-brand text-canvas hover:bg-brand-hover',
  secondary: 'bg-surface text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken',
  tonal: 'bg-sunken text-ink hover:bg-line',
  ghost: 'bg-transparent text-ink hover:bg-sunken',
  danger: 'bg-danger text-white hover:bg-danger/90',
};

// Both sizes keep a 44px hit area on touch screens; "sm" only gets shorter on desktop.
const SIZES: Record<ButtonSize, string> = {
  md: 'min-h-11 px-section py-related text-subhead',
  sm: 'min-h-11 px-group py-tight text-caption lg:min-h-9',
};

/** Class string for anything that should look like a button, such as a router <Link>. */
export function buttonClass({
  variant = 'primary',
  size = 'md',
  isStatic = false,
  fullWidthOnMobile = false,
  className = '',
}: ButtonStyleOptions = {}): string {
  return cn(
    BASE,
    VARIANTS[variant],
    SIZES[size],
    !isStatic && 'motion-safe:active:scale-[0.98] disabled:active:scale-100 aria-disabled:active:scale-100',
    fullWidthOnMobile && 'w-full sm:w-auto sm:justify-self-start',
    className,
  );
}

export type ButtonProps = Omit<ComponentProps<'button'>, 'className'> & ButtonStyleOptions;

export function Button({
  variant,
  size,
  isStatic,
  fullWidthOnMobile,
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass({ variant, size, isStatic, fullWidthOnMobile, className })}
      {...props}
    />
  );
}
