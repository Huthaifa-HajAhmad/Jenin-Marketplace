import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StitchBand, TatreezField } from '@web/components/auth/onboarding/tatreez';
import { cn } from '@web/lib/cn';
import { readReturnPath } from '@web/lib/return-path';

const STEP_COUNT = 3;

function StepDots({ step }: { step: number }) {
  return (
    <div role="img" aria-label={`الخطوة ${step} من ${STEP_COUNT}`} className="mb-6 flex justify-center gap-1.5">
      {Array.from({ length: STEP_COUNT }, (_, i) => (
        <i key={i} className={cn('h-1 w-5 rounded-full transition-colors duration-300', i < step ? 'bg-ink' : 'bg-line-strong')} />
      ))}
    </div>
  );
}

/**
 * The onboarding screen: an olive brand panel with embroidered glyphs on top, and a white
 * sheet that holds one question. Full screen on phones; a centred card from 640px up.
 * `stepKey` replays the slide-in whenever the question changes. `full` fills the whole
 * screen with the brand panel, for the closing welcome. `closable={false}` hides the close
 * link on a step that must be finished, such as the profile of a new account.
 */
export function OnboardingFrame({
  hero,
  step,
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
  return (
    <div className="mx-auto flex min-h-dvh w-full flex-col bg-canvas sm:min-h-[44rem] sm:max-w-md sm:overflow-hidden sm:rounded-card sm:shadow-raised">
      <header
        data-on-brand
        className={cn(
          'relative isolate flex flex-col items-center justify-center gap-3 overflow-hidden bg-brand px-6 text-white',
          'pt-[calc(2.5rem+env(safe-area-inset-top))]',
          full ? 'flex-1 pb-10' : 'min-h-60 pb-14',
        )}
      >
        <TatreezField className="absolute inset-0 -z-10 text-white/[0.08]" />
        {!full && <StitchBand className="absolute inset-x-0 bottom-9 -z-10 text-white/30" />}
        {closable && <Link
          to={readReturnPath()}
          aria-label="رجوع للتصفح"
          className="absolute end-3 top-[calc(0.75rem+env(safe-area-inset-top))] grid size-11 place-items-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="size-5" aria-hidden="true" />
        </Link>}
        <div key={stepKey} className="flex flex-col items-center gap-3 text-center motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-500">
          {hero}
        </div>
      </header>
      <section
        data-on-brand={full || undefined}
        className={cn(
          'relative flex flex-col px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]',
          full ? 'bg-brand' : '-mt-6 flex-1 rounded-t-[1.75rem] bg-canvas pt-6',
        )}
      >
        {step && <StepDots step={step} />}
        <div key={stepKey} className="flex flex-1 flex-col motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-left-6 motion-safe:duration-300">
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
      <h1 ref={heading} tabIndex={-1} className="m-0 text-display font-bold text-ink outline-none">{title}</h1>
      {children && <p className="m-0 mt-2 text-subhead text-ink-muted">{children}</p>}
    </>
  );
}

/** The bottom area that holds the main action, pinned to the bottom of the sheet. */
export function StepActions({ children }: { children: ReactNode }) {
  return <div className="mt-auto space-y-3 pt-8">{children}</div>;
}

export const BIG_BUTTON = 'h-14 w-full text-heading';
