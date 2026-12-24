import { Dress, Hanger } from '@web/components/auth/story/clothes';
import { INK, Move, Paper, Place, PriceText, Thread, WHITE } from '@web/components/auth/story/paper';
import { UmmMohammad } from '@web/components/auth/story/people';

/** The camera frame closes on the dress, then a flash. */
function CameraShot() {
  return (
    <>
      <Move as="fade" delay={1.6}>
        <path d="M44 158V138H64M180 138H200V158M44 318V338H64" stroke={WHITE} strokeWidth="4" fill="none" strokeLinecap="round" />
      </Move>
      <rect className="story-flash" style={{ animationDelay: '2.05s' }} x="44" y="138" width="156" height="200" rx="6" fill={WHITE} />
    </>
  );
}

/** The listing that the photo turns into. */
function ListingCard() {
  return (
    <Move as="pop" delay={2.45}>
      <g transform="translate(140 258) rotate(-5) scale(.92)">
        <rect x="3" y="5" width="104" height="132" rx="14" opacity=".18" />
        <rect width="104" height="132" rx="14" fill={WHITE} />
        <rect x="8" y="8" width="88" height="82" rx="9" fill="#dfeae3" />
        <Place x={52} y={16} scale={0.5}><Dress /></Place>
        <PriceText x={74} y={115} size={17} fill={INK}>80 ₪</PriceText>
        <path d="M22 106c-4-6-13-1-9 6l9 9l9-9c4-7-5-12-9-6z" fill="#c2362f" />
      </g>
    </Move>
  );
}

export function SellingScene() {
  return (
    <>
      <Move as="rise">
        <Paper d="M18 380V166A116 116 0 0 1 250 166V380Z" fill="#3f7056" />
        <Paper d="M36 380V170A98 98 0 0 1 232 170V380Z" fill="#578a6e" />
      </Move>
      <path d="M-200 372H590V480H-200Z" fill="#264d3a" />
      <path d="M40 122H214" className="story-line" pathLength={1} stroke="#f3dcb8" strokeWidth="5" strokeLinecap="round" />
      <Place x={122} y={146} scale={1.34}>
        <Move as="swing" delay={0.2}><Hanger stroke="#f3dcb8" /><Dress /></Move>
      </Place>
      <Thread d="M592 330C530 350 434 308 392 330C350 352 318 330 262 350S150 372 96 354S30 326-4 330S-140 350-202 330" />
      <CameraShot />
      <Move as="from-right" delay={0.25}><Place x={306} y={206} scale={0.92}><UmmMohammad /></Place></Move>
      <ListingCard />
    </>
  );
}
