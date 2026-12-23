import { Check } from 'lucide-react';

const STEPS = ['مؤكد', 'قيد التجهيز', 'جاهز / في النقطة', 'مُسلَّم'] as const;

/** Index of the step an order is on, or null for a cancelled order. */
export function orderStepIndex(status: string): number | null {
  switch (status) {
    case 'pending_seller_confirmation':
      return 0;
    case 'confirmed_preparing':
      return 1;
    case 'ready_for_handover':
      return 2;
    case 'completed':
      return STEPS.length;
    default:
      return null;
  }
}

/** The line on one side of a step circle: hidden at the ends, green once the order has reached it. */
function connectorClass(hidden: boolean, reached: boolean) {
  return `h-0.5 flex-1 ${hidden ? 'invisible' : reached ? 'bg-brand' : 'bg-line'}`;
}

function StepItem({ label, index, currentStep }: { label: string; index: number; currentStep: number }) {
  const done = index < currentStep;
  const current = index === currentStep;
  return (
    <li aria-current={current ? 'step' : undefined} className="flex min-w-0 flex-col items-center gap-1.5 text-center">
      <span className="flex w-full items-center">
        <span className={connectorClass(index === 0, done || current)} />
        <span
          className={`flex size-7 shrink-0 items-center justify-center rounded-full text-micro font-semibold ${
            done ? 'bg-brand text-white' : current ? 'bg-brand-soft text-brand ring-2 ring-brand' : 'bg-sunken text-ink-muted'
          }`}
        >
          {done ? <Check className="size-4" aria-hidden="true" /> : <span className="tabular-nums">{index + 1}</span>}
        </span>
        <span className={connectorClass(index === STEPS.length - 1, done)} />
      </span>
      <span className={`text-micro ${current ? 'font-semibold text-ink' : 'text-ink-muted'}`}>
        {label}
        {done && <span className="sr-only"> (تم)</span>}
      </span>
    </li>
  );
}

/**
 * Four-step order progress. Steps before `currentStep` are done, `currentStep`
 * is in progress, and a value of 4 means the order was handed over.
 * The list follows the reading direction, so in Arabic it runs right to left.
 */
export function OrderStepper({ currentStep, className = '' }: { currentStep: number; className?: string }) {
  return (
    <ol aria-label="مراحل الطلب" className={`m-0 grid list-none grid-cols-4 gap-1 p-0 ${className}`.trim()}>
      {STEPS.map((label, index) => (
        <StepItem key={label} label={label} index={index} currentStep={currentStep} />
      ))}
    </ol>
  );
}
