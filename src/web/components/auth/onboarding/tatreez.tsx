import { useId, type CSSProperties } from 'react';

/**
 * Tatreez is Palestinian cross-stitch embroidery, a craft closely tied to Jenin's clothing.
 * Each motif is a grid of small "x" stitches; `stitches` turns the chosen grid cells into one
 * SVG path, so the pattern is drawn by the browser and needs no image file.
 */
function stitches(cells: Array<[number, number]>, size: number, offset = 0) {
  const arm = size - 1;
  return cells.map(([x, y]) => `M${offset + x * size} ${offset + y * size}l${arm} ${arm}m0-${arm}l-${arm} ${arm}`).join('');
}

function gridCells(span: number, keep: (dx: number, dy: number) => boolean): Array<[number, number]> {
  const mid = (span - 1) / 2;
  const cells: Array<[number, number]> = [];
  for (let y = 0; y < span; y++) {
    for (let x = 0; x < span; x++) if (keep(Math.abs(x - mid), Math.abs(y - mid))) cells.push([x, y]);
  }
  return cells;
}

// A diamond with a cross at its heart, a common Jenin-area motif.
const STAR = stitches(gridCells(9, (dx, dy) => dx + dy === 4 || dx + dy === 0 || (dx + dy === 2 && (dx === 0 || dy === 0))), 4, 6);
// A small diamond for the stitched border line.
const SEED = stitches(gridCells(5, (dx, dy) => dx + dy === 2 || dx + dy === 0), 3, 3);

/** The faint embroidered field behind the brand panel. */
export function TatreezField({ className = '' }: { className?: string }) {
  const id = useId();
  return (
    <svg aria-hidden="true" className={className} width="100%" height="100%">
      <defs>
        <pattern id={id} width="48" height="48" patternUnits="userSpaceOnUse">
          <path d={STAR} stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" fill="none" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

/** A single stitched border line, like the hem of an embroidered dress. */
export function StitchBand({ className = '' }: { className?: string }) {
  const id = useId();
  return (
    <svg aria-hidden="true" className={className} width="100%" height="21">
      <defs>
        <pattern id={id} width="24" height="21" patternUnits="userSpaceOnUse">
          <path d={SEED} stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" fill="none" />
        </pattern>
      </defs>
      <rect width="100%" height="21" fill={`url(#${id})`} />
    </svg>
  );
}

/**
 * The hem as a progress line. A bright copy of the stitches lies exactly over the faint ones
 * and is cut off after the finished steps, between two motifs (each is 24px wide). The cut moves in small jumps, one stitch at a time.
 */
export function HemProgress({ step, previous, count, className = '' }: {
  step: number;
  previous: number;
  count: number;
  className?: string;
}) {
  const unsewn = (done: number) => `${100 - (done / count) * 100}%`;
  return (
    <div role="img" aria-label={`الخطوة ${step} من ${count}`} className={className}>
      <StitchBand className="block text-white/25" />
      <div
        className="absolute inset-0 [clip-path:inset(0_0_0_var(--unsewn))] supports-[width:round(down,1px,1px)]:[clip-path:inset(0_0_0_round(down,var(--unsewn),24px))] motion-safe:animate-sew"
        style={{ '--unsewn': unsewn(step), '--unsewn-before': unsewn(previous) } as CSSProperties}
      >
        <StitchBand className="block text-white" />
      </div>
    </div>
  );
}

const RING_STITCHES = 28;
const RING_STITCH_DELAY_MS = 22;

/** The ring around the welcome check mark, sewn one stitch after another from the top. */
export function StitchRing({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 120 120" className={className}>
      {Array.from({ length: RING_STITCHES }, (_, i) => {
        const angle = (i / RING_STITCHES) * Math.PI * 2 - Math.PI / 2;
        const x = 60 + Math.cos(angle) * 54;
        const y = 60 + Math.sin(angle) * 54;
        return (
          <path
            key={i}
            d={`M${x - 2.5} ${y - 2.5}l5 5m0-5l-5 5`}
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            className="motion-safe:animate-stitch"
            style={{ animationDelay: `${200 + i * RING_STITCH_DELAY_MS}ms` }}
          />
        );
      })}
    </svg>
  );
}
