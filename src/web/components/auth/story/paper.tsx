import { useId, type ReactNode } from 'react';

/**
 * Building blocks for the cut-paper pictures: flat pieces of colour, each with its own soft
 * shadow. Shadows are plain see-through copies, because blur filters are slow on older phones.
 */

export const INK = '#1d1a18';
export const CREAM = '#fff6e9';
export const WHITE = '#fff';
export const GREEN = '#193f33';
export const GOLD = '#f0b04a';

/** Draws the same shape twice in faint black, slightly lower. The shape must not set its own fill. */
function Shadow({ children }: { children: ReactNode }) {
  return (
    <>
      <g fill="#000" opacity=".1" transform="translate(1.5 5)">{children}</g>
      <g fill="#000" opacity=".14" transform="translate(.8 2.2)">{children}</g>
    </>
  );
}

/** One piece of cut paper. */
export function Paper({ d, fill }: { d: string; fill: string }) {
  return (
    <>
      <Shadow><path d={d} /></Shadow>
      <path d={d} fill={fill} />
    </>
  );
}

/** A joint of an arm: its centre and its radius. */
export type Joint = readonly [x: number, y: number, radius: number];

/** The four-sided piece between two joints, so an arm narrows smoothly from one to the next. */
function boneBetween([x1, y1, r1]: Joint, [x2, y2, r2]: Joint): string {
  const across = Math.atan2(y2 - y1, x2 - x1) + Math.PI / 2;
  const [dx, dy] = [Math.cos(across), Math.sin(across)];
  const corners = [
    [x1 + dx * r1, y1 + dy * r1], [x1 - dx * r1, y1 - dy * r1],
    [x2 - dx * r2, y2 - dy * r2], [x2 + dx * r2, y2 + dy * r2],
  ];
  return `M${corners.map((corner) => corner.map((value) => value.toFixed(1)).join(' ')).join('L')}Z`;
}

function LimbShape({ joints }: { joints: readonly Joint[] }) {
  return (
    <>
      {joints.map(([x, y, r]) => <circle key={`${x},${y}`} cx={x} cy={y} r={r} />)}
      {joints.slice(1).map((joint, i) => <path key={i} d={boneBetween(joints[i]!, joint)} />)}
    </>
  );
}

/** An arm or a finger: round joints with narrowing pieces between them. */
export function Limb({ joints, fill }: { joints: readonly Joint[]; fill: string }) {
  return (
    <>
      <Shadow><LimbShape joints={joints} /></Shadow>
      <g fill={fill}><LimbShape joints={joints} /></g>
    </>
  );
}

/** A hand with one thumb. The wrist is at x, y and the fingers point along the angle (in degrees). */
export function Hand({ x, y, angle, skin, mirrored = false }: { x: number; y: number; angle: number; skin: string; mirrored?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(1 ${mirrored ? -1 : 1})`}>
      <Limb joints={[[0, 0, 7], [9, 0, 8], [15, 1, 6]]} fill={skin} />
      <g fill={skin}><LimbShape joints={[[5, -5, 4], [13, -10, 3.2]]} /></g>
    </g>
  );
}

/** A row of small embroidered diamonds. */
export function Stitches({ xs, y, scale, fill }: { xs: readonly number[]; y: number; scale: number; fill: string }) {
  return (
    <>
      {xs.map((x) => (
        <path
          key={x}
          transform={`translate(${x} ${y}) scale(${scale})`}
          fill={fill}
          d="M0-9L4-4.500L0 0L-4-4.500ZM0 9L4 4.500L0 0L-4 4.500ZM-9 0L-4.500 4L0 0L-4.500-4ZM9 0L4.500 4L0 0L4.500-4Z"
        />
      ))}
    </>
  );
}

/** A thin line drawn on top of the paper, such as a fold or a shine. */
export function Crease({ d, stroke = WHITE, opacity = 1, width = 2 }: { d: string; stroke?: string; opacity?: number; width?: number }) {
  return <path d={d} stroke={stroke} strokeOpacity={opacity} strokeWidth={width} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
}

/** Puts a drawing somewhere in the scene. `mirrored` turns a person to face the other way. */
export function Place({ x, y, scale = 1, mirrored = false, children }: { x: number; y: number; scale?: number; mirrored?: boolean; children: ReactNode }) {
  return <g transform={`translate(${x} ${y}) scale(${mirrored ? -scale : scale} ${scale})`}>{children}</g>;
}

type Motion = 'pop' | 'rise' | 'from-right' | 'from-left' | 'fade' | 'lift' | 'swing' | 'pay' | 'give-bag' | 'give-coat';

/** Moves its content into place once. The motions are in story.css; `delay` is in seconds. */
export function Move({ as, delay = 0, children }: { as: Motion; delay?: number; children: ReactNode }) {
  return <g className={`story-move story-${as}`} style={{ animationDelay: `${delay}s` }}>{children}</g>;
}

export function PriceText({ x, y, size, fill, weight = 700, children }: { x: number; y: number; size: number; fill: string; weight?: number; children: string }) {
  return <text x={x} y={y} fontSize={size} fontWeight={weight} fill={fill} textAnchor="middle">{children}</text>;
}

/** The dashed thread that sews itself across a scene. It enters where the previous scene's thread left. */
export function Thread({ d }: { d: string }) {
  const id = useId();
  return (
    <>
      <mask id={id} maskUnits="userSpaceOnUse" x="-210" y="0" width="820" height="480">
        <path d={d} pathLength={1} className="story-thread" stroke={WHITE} strokeWidth="12" fill="none" />
      </mask>
      <path d={d} mask={`url(#${id})`} stroke={CREAM} strokeWidth="3" strokeDasharray="9 7" strokeLinecap="round" fill="none" />
    </>
  );
}
