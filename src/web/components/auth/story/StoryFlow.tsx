import { useRef, useState, type PointerEvent } from 'react';
import { ChevronRight } from 'lucide-react';
import { BIG_BUTTON, StepActions, StepHeading, usePreviousStep } from '@web/components/auth/onboarding/OnboardingFrame';
import { HemProgress, TatreezField } from '@web/components/auth/onboarding/tatreez';
import { SCENES, type StoryScene } from '@web/components/auth/story/scenes';
import { Button } from '@web/components/ui';
import { cn } from '@web/lib/cn';
import './story.css';

const SWIPE_PX = 50;

/** Arabic pages turn from left to right, so a swipe to the right moves forward. */
function useSwipe(onForward: () => void, onBack: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    // Only the first finger or the main mouse button can turn the page.
    onPointerDown: (e: PointerEvent) => { start.current = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; },
    onPointerCancel: () => { start.current = null; },
    onPointerUp: (e: PointerEvent) => {
      if (!start.current || !e.isPrimary) return;
      const [across, down] = [e.clientX - start.current.x, e.clientY - start.current.y];
      start.current = null;
      if (Math.abs(across) < SWIPE_PX || Math.abs(across) < Math.abs(down)) return;
      if (across > 0) onForward();
      else onBack();
    },
  };
}

function ScenePicture({ alt, Art }: Pick<StoryScene, 'alt' | 'Art'>) {
  return (
    <svg
      role="img"
      aria-label={alt}
      viewBox="0 60 390 340"
      preserveAspectRatio="xMidYMax meet"
      // Ends where the 21px progress line begins, which sits 2.25rem above the bottom.
      className="absolute inset-x-0 top-0 h-[calc(100%-2.25rem-21px)] w-full"
    >
      <Art />
    </svg>
  );
}

function SceneButtons({ isFirst, isLast, onForward, onBack }: { isFirst: boolean; isLast: boolean; onForward: () => void; onBack: () => void }) {
  return (
    <div className="flex gap-2.5">
      <Button onClick={onForward} className={cn(BIG_BUTTON, 'min-w-0 flex-1')}>{isLast ? 'ابدأ' : 'التالي'}</Button>
      {!isFirst && (
        <Button variant="secondary" aria-label="المشهد السابق" onClick={onBack} className="size-14 shrink-0 p-0">
          <ChevronRight className="size-5" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

/** Four short scenes about how the marketplace works. The visitor moves on when they are ready. */
export function StoryFlow({ onDone }: { onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const step = index + 1;
  const previous = usePreviousStep(step);
  const isLast = step === SCENES.length;
  const forward = () => (isLast ? onDone() : setIndex(index + 1));
  const back = () => setIndex(Math.max(0, index - 1));
  const swipe = useSwipe(forward, back);
  const { panel, title, fact, alt, Art } = SCENES[index]!;

  return (
    <div className="mx-auto flex min-h-dvh w-full flex-col bg-canvas sm:min-h-[44rem] sm:max-w-md sm:overflow-hidden sm:rounded-card sm:shadow-raised">
      <header
        data-on-brand
        {...swipe}
        className={cn('relative isolate min-h-64 flex-1 touch-pan-y overflow-hidden text-white transition-colors duration-500 select-none', panel)}
      >
        <TatreezField className="absolute inset-0 -z-10 text-white/[0.08]" />
        <ScenePicture key={title} alt={alt} Art={Art} />
        <HemProgress key={`hem-${step}`} step={step} previous={previous} count={SCENES.length} className="absolute inset-x-0 bottom-9" />
        <button
          type="button"
          onClick={onDone}
          className="absolute end-3 top-[calc(0.75rem+env(safe-area-inset-top))] min-h-11 rounded-full bg-black/60 px-4 text-subhead font-medium text-white transition-colors hover:bg-black/75"
        >
          تخطٍّ
        </button>
      </header>
      <section className="relative -mt-6 flex min-h-64 flex-col rounded-t-[1.75rem] bg-canvas px-6 pt-7 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <div
          key={title}
          className={cn(
            'motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300 motion-safe:ease-out-strong',
            step < previous ? 'motion-safe:slide-in-from-right-6' : 'motion-safe:slide-in-from-left-6',
          )}
        >
          <StepHeading title={title}>{fact}</StepHeading>
        </div>
        <StepActions>
          <SceneButtons isFirst={index === 0} isLast={isLast} onForward={forward} onBack={back} />
        </StepActions>
      </section>
    </div>
  );
}
