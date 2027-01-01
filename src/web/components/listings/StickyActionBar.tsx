import type { ReactNode } from 'react';

/**
 * Keeps a product page's main action on screen below 1024px: it sits just above the
 * bottom dock (the dock floats 0.75rem up from 768px). From 1024px it is an ordinary
 * inline block. The page adds bottom padding so the bar never covers its last lines.
 * `message` is the answer to the action, so it always appears beside the button that caused it.
 * `price` repeats the price beside the button on phones, where the real one has scrolled away.
 */
export function StickyActionBar({ message, price, children }: { message?: ReactNode; price?: ReactNode; children: ReactNode }) {
  return (
    <div
      data-slot="sticky-action-bar"
      className="space-y-2 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[calc(4.625rem+max(env(safe-area-inset-bottom),0.25rem))] max-lg:z-20 max-lg:border-t max-lg:border-line/70 max-lg:bg-canvas/90 max-lg:px-4 max-lg:py-2.5 max-lg:backdrop-blur-md max-md:after:absolute max-md:after:inset-x-0 max-md:after:top-full max-md:after:h-4 max-md:after:bg-canvas md:max-lg:bottom-[calc(5.625rem+env(safe-area-inset-bottom))]"
    >
      {message}
      <div className="flex items-center gap-4">
        {price && <span className="shrink-0 text-heading font-bold text-ink lg:hidden">{price}</span>}
        <div className="min-w-0 flex-1 [&>*]:w-full">{children}</div>
      </div>
    </div>
  );
}
