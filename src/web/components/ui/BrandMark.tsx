/**
 * The Jenin Marketplace mark: an olive sprig with one olive. It is drawn in the text colour
 * around it (`currentColor`), so it is ivory on the olive header and panels.
 * public/favicon.svg and the app icons use the same drawing on an olive background.
 */
export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 44 52" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M6 49Q27 28 32 7Q26 33 6 49M27 24Q25 5 40 1Q41 14 27 24M21 32Q8 26 10 10Q23 17 21 32M17 39Q30 23 43 28Q33 40 17 39M11 43Q0 39 1 26Q12 30 11 43" />
      <ellipse cx="31" cy="44" rx="6" ry="4" transform="rotate(-22 31 44)" />
    </svg>
  );
}
