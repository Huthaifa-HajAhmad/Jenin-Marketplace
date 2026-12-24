import { ShoppingBag } from '@web/components/auth/story/clothes';
import { GREEN, Move, Paper, Place, PriceText, Thread, WHITE } from '@web/components/auth/story/paper';
import { Salma, SalmaArm, ShopKeeper, ShopKeeperArm } from '@web/components/auth/story/people';

const BLUE = '#1d5b79';
const BANKNOTE = '#4f8a63';

function Counter() {
  return (
    <Move as="rise">
      <path d="M-200 330H590V346H-200Z" fill="#f3dcb8" />
      <path d="M-200 346H590V480H-200Z" fill="#b97b45" />
      <path d="M-200 346H590V354H-200Z" opacity=".16" />
      <path d="M40 370H170V480H40ZM220 370H350V480H220Z" opacity=".07" />
    </Move>
  );
}

function Banknotes() {
  return (
    <g transform="translate(236 306) rotate(-10)">
      <rect x="-40" y="-8" width="58" height="28" rx="3" fill="#7fb58f" />
      <rect x="-37" y="-12" width="58" height="28" rx="3" fill="#a9d6b5" stroke={BANKNOTE} strokeWidth="1.6" />
      <circle cx="-8" cy="2" r="8.5" fill="none" stroke={BANKNOTE} strokeWidth="1.8" />
      <PriceText x={-8} y={6.5} size={11} fill={GREEN}>₪</PriceText>
    </g>
  );
}

function DoneSeal() {
  return (
    <Move as="pop" delay={2.5}>
      <g transform="translate(196 152)">
        <circle r="32" fill={WHITE} />
        <circle r="26.5" fill="none" stroke={BLUE} strokeWidth="2" strokeDasharray="4 4" />
        <path d="M-12 1l8 8l16-18" className="story-line" style={{ animationDelay: '2.7s' }} pathLength={1} fill="none" stroke={BLUE} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </Move>
  );
}

export function PickupScene() {
  return (
    <>
      <Move as="rise">
        <Paper d="M44 380V214A151 151 0 0 1 346 214V380Z" fill="#2a6684" />
        <Paper d="M66 380V218A129 129 0 0 1 324 218V380Z" fill="#4384a2" />
      </Move>
      <Thread d="M592 330C530 350 424 360 392 330C360 300 376 226 334 164S228 82 158 98S50 262-4 330S-140 350-202 330" />
      <Move as="from-left" delay={0.1}><Place x={78} y={200} scale={0.92} mirrored><ShopKeeper /></Place></Move>
      <Move as="from-right" delay={0.1}><Place x={312} y={200} scale={0.92}><Salma /></Place></Move>
      <Counter />
      <Move as="give-bag" delay={0.9}>
        <Place x={200} y={240}><ShoppingBag /></Place>
        <Place x={78} y={200} scale={0.92} mirrored><ShopKeeperArm /></Place>
      </Move>
      <Move as="pay" delay={1.7}>
        <Banknotes />
        <Place x={312} y={200} scale={0.92}><SalmaArm /></Place>
      </Move>
      <DoneSeal />
    </>
  );
}
