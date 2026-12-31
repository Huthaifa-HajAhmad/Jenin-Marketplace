import { useId, type ReactNode } from 'react';

/**
 * A question answered with several buttons or boxes. The error is linked to the whole
 * group, and data-invalid lets the form move to it after a failed publish.
 */
export function QuestionGroup({ legend, legendClass = 'text-heading font-semibold', error, isRequired = false, children }: {
  legend: string;
  legendClass?: string;
  error?: string;
  isRequired?: boolean;
  children: ReactNode;
}) {
  const errorId = useId();
  return (
    <fieldset data-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} className="space-y-related border-0 p-0">
      <legend className={`text-ink ${legendClass} ${isRequired ? 'required-mark' : ''}`}>{legend}</legend>
      {children}
      {error && <p id={errorId} className="text-caption font-medium text-danger">{error}</p>}
    </fieldset>
  );
}
