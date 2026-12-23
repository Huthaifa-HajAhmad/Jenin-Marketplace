import { useId } from 'react';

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

/** A ring of stitches around the welcome check mark. */
export function StitchRing({ className = '' }: { className?: string }) {
  const count = 28;
  const marks = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    const x = 60 + Math.cos(angle) * 54;
    const y = 60 + Math.sin(angle) * 54;
    return `M${x - 2} ${y - 2}l4 4m0-4l-4 4`;
  }).join('');
  return (
    <svg aria-hidden="true" viewBox="0 0 120 120" className={className}>
      <path d={marks} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" fill="none" />
    </svg>
  );
}
