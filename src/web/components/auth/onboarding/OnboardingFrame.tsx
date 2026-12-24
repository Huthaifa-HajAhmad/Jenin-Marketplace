import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { HemProgress, TatreezField } from '@web/components/auth/onboarding/tatreez';
import { cn } from '@web/lib/cn';
import { readReturnPath } from '@web/lib/return-path';

const STEP_COUNT = 3;

/** Remembers the step before this one, so the motion can run forward or back. */
export function usePreviousStep(step: number) {
  const [move, setMove] = useState({ step, previous: step - 1 });
  if (step !== move.step) setMove({ step, previous: move.step });
  return move.previous;
}

function CloseLink() {
  return (
    <Link
      to={readReturnPath()}
      aria-label="رجوع للتصفح"
      className="absolute end-3 top-[calc(0.75rem+env(safe-area-inset-top))] grid size-11 place-items-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
    >
      <X className="size-5" aria-hidden="true" />
    </Link>
  );
}

/**
 * The onboarding screen: an olive brand panel with embroidered glyphs on top, and a white
 * sheet that holds one question. Full screen on phones; a centred card from 640px up.
 * The embroidered hem between them is the progress line: each step sews it further.
 * `stepKey` replays the motion whenever the question changes. `full` fills the whole
 * screen with the brand panel, for the closing welcome. `closable={false}` hides the close
 * link on a step that must be finished, such as the profile of a new account.
 */
export function OnboardingFrame({
  hero,
  step = STEP_COUNT,
  stepKey,
  full = false,
  closable = true,
  children,
}: {
  hero: ReactNode;
  step?: number;
  stepKey: string;
  full?: boolean;
  closable?: boolean;
  children: ReactNode;
}) {
  const previous = usePreviousStep(step);
  const direction = step < previous ? 'back' : 'forward';
  return (
    <div
      className={cn(
        'mx-auto flex min-h-dvh w-full flex-col bg-canvas sm:min-h-[44rem] sm:max-w-md sm:overflow-hidden sm:rounded-card sm:shadow-raised',
        full && 'bg-brand motion-safe:animate-panel-fill',
      )}
    >
      <header
        data-on-brand
        className={cn(
          'relative isolate flex flex-col items-center justify-center gap-3 overflow-hidden bg-brand px-6 text-white',
          'pt-[calc(2.5rem+env(safe-area-inset-top))]',
          full ? 'flex-1 pb-10' : 'min-h-[max(15rem,32dvh)] pb-16 sm:min-h-60',
        )}
      >
        <TatreezField className="absolute inset-0 -z-10 text-white/[0.08]" />
        {!full && (
          <HemProgress
            key={stepKey}
            step={step}
            previous={previous}
            count={STEP_COUNT}
            className="absolute inset-x-0 bottom-9 -z-10"
          />
        )}
        {closable && <CloseLink />}
        <div key={`hero-${stepKey}`} className="flex flex-col items-center gap-3 text-center motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-500 motion-safe:ease-out-strong">
          {hero}
        </div>
      </header>
      <section
        data-on-brand={full || undefined}
        className={cn(
          'relative flex flex-col px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]',
          full ? 'bg-brand' : '-mt-6 flex-1 rounded-t-[1.75rem] bg-canvas pt-8',
        )}
      >
        <div
          key={stepKey}
          data-direction={direction}
          className={cn(
            'flex flex-1 flex-col motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300 motion-safe:ease-out-strong',
            // Arabic reads from right to left, so "forward" arrives from the left.
            direction === 'back' ? 'motion-safe:slide-in-from-right-6' : 'motion-safe:slide-in-from-left-6',
          )}
        >
          {children}
        </div>
      </section>
    </div>
  );
}

/**
 * Moves keyboard focus to a heading when its step appears. The steps share one address,
 * so the app's usual focus move on navigation does not run between them.
 */
export function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => ref.current?.focus(), []);
  return ref;
}

/** The heading and the one-line context under it, shared by every question. */
export function StepHeading({ title, children }: { title: ReactNode; children?: ReactNode }) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="text-display font-bold text-ink outline-none">{title}</h1>
      {children && <p className="mt-2 text-subhead text-ink-muted">{children}</p>}
    </>
  );
}

/** The bottom area that holds the main action, pinned to the bottom of the sheet. */
export function StepActions({ children }: { children: ReactNode }) {
  return <div className="mt-auto space-y-3 pt-8">{children}</div>;
}

export const BIG_BUTTON = 'h-14 w-full text-heading';
