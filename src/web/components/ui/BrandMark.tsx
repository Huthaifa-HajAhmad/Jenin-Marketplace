/**
 * The Jenin Marketplace mark: a white shopping bag on a near-black tile, with the
 * letter "ج" (the first letter of Jenin) cut out of the bag. The letter is drawn as a
 * shape taken from IBM Plex Sans Arabic Bold, so it looks the same without the font.
 * public/favicon.svg and the app icons use the same drawing.
 */
export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" className={className}>
      <rect width="40" height="40" rx="10" className="fill-ink" />
      <g transform="translate(0 -1.2)">
        <path d="M11 15.5h18l1.6 16a2 2 0 0 1-2 2.2H11.4a2 2 0 0 1-2-2.2Z" fill="white" />
        <path d="M15.5 15.5v-2.2a4.5 4.5 0 0 1 9 0v2.2" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M19.87 31.6Q18.63 31.6 17.66 31.28Q16.69 30.96 16.01 30.36Q15.33 29.76 14.97 28.89Q14.61 28.03 14.61 26.92Q14.61 25.15 15.84 23.95Q17.06 22.75 19.67 21.93L23.01 20.89V20.79L17.06 20.66V21.85H15.13V20.59Q15.13 19.32 15.78 18.72Q16.42 18.13 17.9 18.21L24.45 18.61V22.42L20.71 23.42Q19.54 23.74 18.73 24.03Q17.93 24.31 17.43 24.65Q16.92 25 16.7 25.44Q16.47 25.89 16.47 26.49V26.69Q16.47 27.28 16.65 27.72Q16.82 28.16 17.24 28.47Q17.66 28.77 18.34 28.93Q19.02 29.09 20.03 29.09Q21.18 29.09 22.25 28.66Q23.33 28.23 24.13 27.44L25.39 29.42Q24.37 30.44 22.92 31.02Q21.47 31.6 19.87 31.6ZM19.66 27.46Q19.22 27.46 18.94 27.19Q18.67 26.92 18.67 26.34Q18.67 25.75 18.94 25.48Q19.22 25.22 19.66 25.22H19.99Q20.43 25.22 20.7 25.48Q20.98 25.75 20.98 26.34Q20.98 26.92 20.7 27.19Q20.43 27.46 19.99 27.46Z" className="fill-ink" />
      </g>
    </svg>
  );
}
