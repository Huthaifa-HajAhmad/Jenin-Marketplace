import type { ReactNode } from 'react';

/**
 * Keeps a product page's main action on screen below 1024px: it sits just above the
 * bottom dock (the dock floats 0.75rem up from 768px). From 1024px it is an ordinary
 * inline block. The page adds bottom padding so the bar never covers its last lines.
 */
export function StickyActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[calc(3.75rem+max(env(safe-area-inset-bottom),0.25rem))] max-lg:z-20 max-lg:border-t max-lg:border-line/70 max-lg:bg-canvas/90 max-lg:px-4 max-lg:py-2.5 max-lg:backdrop-blur-md md:max-lg:bottom-[calc(5.25rem+env(safe-area-inset-bottom))] [&>*]:w-full">
      {children}
    </div>
  );
}
