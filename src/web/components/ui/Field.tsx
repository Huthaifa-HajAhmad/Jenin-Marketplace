import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@web/lib/cn';

/** Props that Field hands to its control so the label, hint and error are announced together. */
export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
}

/**
 * A visible label above one control, with an optional short hint and an error line.
 * Usage: <Field label="السعر" error={err}>{(control) => <Input {...control} />}</Field>
 */
export function Field({
  label,
  hint,
  error,
  isRequired = false,
  className = '',
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Adds a red star after the label. */
  isRequired?: boolean;
  className?: string;
  children: (control: FieldControlProps) => ReactNode;
}) {
  const id = useId();
  const hintId = hint && !error ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex min-w-0 flex-col gap-related', className)}>
      <label htmlFor={id} className={cn('text-subhead font-medium text-ink', isRequired && 'required-mark')}>
        {label}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {hint && !error && (
        <p id={hintId} className="text-caption text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-caption font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export const CONTROL_CLASS =
  'w-full min-w-0 rounded-control bg-surface px-group text-body text-ink ring-1 ring-inset ring-line-strong ' +
  'placeholder:text-ink-muted transition-[box-shadow] duration-150 ' +
  'focus:ring-2 focus:ring-brand aria-invalid:ring-2 aria-invalid:ring-danger ' +
  'disabled:cursor-not-allowed disabled:bg-sunken disabled:text-ink-muted';

export function Input({ className = '', ...props }: ComponentProps<'input'>) {
  return <input className={cn('h-11', CONTROL_CLASS, className)} {...props} />;
}

export function Textarea({ className = '', rows = 4, ...props }: ComponentProps<'textarea'>) {
  return <textarea rows={rows} className={cn('min-h-24 py-related', CONTROL_CLASS, className)} {...props} />;
}
