import { Hanger, Jacket } from '@web/components/auth/story/clothes';
import { CREAM, GREEN, INK, Move, Paper, Place, PriceText, Thread, WHITE } from '@web/components/auth/story/paper';
import { AbuKhalil } from '@web/components/auth/story/people';

const TERRACOTTA = '#b0412a';
const WOOD = '#6d4a2c';
const JACKETS = [{ x: 84, fill: '#1d5b79' }, { x: 130, fill: '#5c6b39' }, { x: 176, fill: '#7f3f58' }];

function ShopFront() {
  return (
    <Move as="rise">
      <path d="M14 104H376V372H14Z" fill="#8d2f1b" />
      <path d="M28 130H362V372H28Z" fill="#f0bf64" />
      <path d="M28 130H362V158H28Z" opacity=".08" />
      <path d="M250 176h92v8h-92zM250 222h92v8h-92z" fill="#cf9f6a" />
      <path d="M258 176v-14h22v14zM284 176v-10h24v10zM312 176v-17h20v17z" fill="#1d5b79" />
      <path d="M258 222v-15h30v15z" fill="#e2b04f" />
      <path d="M312 222v-18h22v18z" fill="#6b4e71" />
      <Paper d="M4 74H386L372 122H18Z" fill={CREAM} />
      <path d="M58.600 74h54.600l-4 48H63.400zM167.800 74h54.600v48h-54.600zM277 74h54.600l-5 48h-46z" fill={GREEN} />
      {Array.from({ length: 12 }, (_, i) => (
        <path key={i} d={`M${18 + i * 29.5} 122a14.750 12 0 0 0 29.500 0z`} fill={i % 2 ? '#e9dcc6' : CREAM} />
      ))}
    </Move>
  );
}

/** The new tag: the old price is crossed out, then the lower one appears. */
function PriceTag() {
  return (
    <Move as="pop" delay={1.4}>
      <g transform="translate(140 252)">
        <Move as="swing" delay={1.5}>
          <path d="M46-22V8" stroke={INK} strokeWidth="2" />
          <path d="M49 4L95 28V108a9 9 0 0 1-9 9H12a9 9 0 0 1-9-9V28Z" opacity=".16" />
          <path d="M46 0L92 24V104a9 9 0 0 1-9 9H9a9 9 0 0 1-9-9V24Z" fill={WHITE} />
          <circle cx="46" cy="16" r="5" fill={TERRACOTTA} />
          <PriceText x={46} y={52} size={17} fill="#6e6a64" weight={500}>200 ₪</PriceText>
          <path d="M20 47H72" className="story-line" style={{ animationDelay: '2.05s' }} pathLength={1} stroke={TERRACOTTA} strokeWidth="3.5" strokeLinecap="round" />
          <Move as="pop" delay={2.4}><PriceText x={46} y={90} size={26} fill={TERRACOTTA}>170 ₪</PriceText></Move>
        </Move>
      </g>
    </Move>
  );
}

export function ShopDealScene() {
  return (
    <>
      <ShopFront />
      <path d="M-200 372H590V480H-200Z" fill="#7d2916" />
      <path d="M44 184H222M58 184V372M208 184V372M44 372H72M194 372H222" stroke={WOOD} strokeWidth="6" strokeLinecap="round" />
      {JACKETS.map(({ x, fill }, i) => (
        <Place key={x} x={x} y={206} scale={1.14}>
          <Move as="swing" delay={0.35 + i * 0.15}><Hanger stroke={WOOD} /><Jacket fill={fill} /></Move>
        </Place>
      ))}
      <PriceTag />
      <Move as="from-right" delay={0.4}><Place x={312} y={212} scale={0.92}><AbuKhalil /></Place></Move>
      <Thread d="M592 330C530 350 418 314 392 330C366 346 340 384 280 384S90 392 50 376S14 338-4 330S-140 350-202 330" />
    </>
  );
}
