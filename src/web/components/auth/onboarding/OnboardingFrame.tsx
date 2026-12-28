import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { HemProgress, TatreezField } from '@web/components/auth/onboarding/tatreez';
import { cn } from '@web/lib/cn';
import { readReturnPath } from '@web/lib/return-path';

const STEP_COUNT = 3;

/**
 * The two parts of every onboarding screen: a coloured panel and a sheet with text. The sheet
 * lies under the panel, or beside it in a wide window. The panel is then on the left, so
 * Arabic readers start at the text.
 */
export const SCREEN_CLASS = 'flex w-full flex-1 flex-col bg-canvas wide:flex-row-reverse';
export const PANEL_CLASS = 'relative isolate overflow-hidden text-white wide:w-1/2 wide:flex-none';
export const SHEET_CLASS = 'relative -mt-6 flex flex-col rounded-t-[1.75rem] bg-canvas px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] wide:mt-0 wide:w-1/2 wide:flex-none wide:justify-center wide:rounded-none wide:py-8';
/** Keeps lines of text and buttons at a comfortable width when the sheet is wide. */
export const COLUMN_CLASS = 'mx-auto w-full max-w-md';

/** Remembers the step before this one, so the motion can run forward or back. */
export function usePreviousStep(step: number) {
  const [move, setMove] = useState({ step, previous: step - 1 });
  if (step !== move.step) setMove({ step, previous: move.step });
  return move.previous;
}

export function CloseLink() {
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
 * sheet that holds one question. In a wide window the two stand side by side.
 * The embroidered hem on the panel is the progress line: each step sews it further.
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
    <div className={cn(SCREEN_CLASS, full && 'bg-brand motion-safe:animate-panel-fill wide:flex-col')}>
      <header
        data-on-brand
        className={cn(
          PANEL_CLASS,
          'flex flex-col items-center justify-center gap-3 bg-brand px-6',
          'pt-[calc(2.5rem+env(safe-area-inset-top))]',
          full ? 'flex-1 pb-10 wide:w-full wide:flex-1' : 'min-h-[max(15rem,32dvh)] pb-16',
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
        className={full ? 'px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]' : cn(SHEET_CLASS, 'flex-1 pt-8')}
      >
        <div
          key={stepKey}
          data-direction={direction}
          className={cn(
            COLUMN_CLASS,
            'flex flex-1 flex-col wide:flex-none motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300 motion-safe:ease-out-strong',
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

/** The area that holds the main action: at the bottom of the sheet, or right under the text in a wide window. */
export function StepActions({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn(className, 'mt-auto space-y-3 pt-8 wide:mt-0')}>{children}</div>;
}

export const BIG_BUTTON = 'h-14 w-full text-heading';
