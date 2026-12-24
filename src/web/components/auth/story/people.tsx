import { GOLD, GREEN, Hand, INK, Limb, Move, Paper, Stitches } from '@web/components/auth/story/paper';

/**
 * The story's fictional people. They have no faces, so nobody looks like a real person.
 * Each looks to the left with the chin near 0,0. The arm that works in front of other things
 * is a separate drawing where a scene needs to put something between it and the body.
 */

const BODY = 'M-22 24C-58 32-68 74-76 226H76C70 74 58 32 22 24Z';
const FACE = 'M-28-30C-31 4-20 26-3 28C17 26 28 4 27-26C24-50-25-52-28-30Z';
const NECK = 'M-14 6V30C-6 42 8 42 16 30V6Z';
const SHIRT = '#fbf3e3';

function Headscarf({ fill, fold, skin }: { fill: string; fold: string; skin: string }) {
  return (
    <>
      <Paper d="M-2-72C-44-72-46-30-42-4C-40 20-58 34-56 52C-30 72 34 68 52 48C52 30 36 18 38-6C40-40 34-72-2-72Z" fill={fill} />
      <Paper d="M-32-28C-34 6-22 22-10 24C8 22 20 0 18-26C8-42-26-48-32-28Z" fill={skin} />
      <Paper d="M20-50C34-20 6 26-46 36C-20 60 38 52 52 48C52 30 36 18 38-6C39-28 34-44 20-50Z" fill={fold} />
    </>
  );
}

/** A long dress with an embroidered panel down the front. */
function EmbroideredDress({ fill, panel }: { fill: string; panel: string }) {
  return (
    <>
      <Paper d={BODY} fill={fill} />
      <Paper d="M-22 46H22L30 226H-32Z" fill={panel} />
      {[64, 88, 112, 136, 160, 184].map((y) => (
        <g key={y}>
          <Stitches xs={[0]} y={y} scale={1.1} fill={GOLD} />
          <Stitches xs={[-16, 16]} y={y} scale={0.5} fill="#e2703a" />
        </g>
      ))}
    </>
  );
}

function ShirtAndApron() {
  return (
    <>
      <Paper d={BODY} fill="#f4ead8" />
      <Paper d="M-44 86C-20 96 20 96 44 86L56 226H-58Z" fill={GREEN} />
      <Paper d="M-44 88L-33 30L-25 29L-32 90ZM44 88L33 30L25 29L32 90Z" fill={GREEN} />
      <Stitches xs={[-36, -18, 0, 18, 36]} y={176} scale={0.8} fill={GOLD} />
    </>
  );
}

export function UmmMohammad() {
  const skin = '#dba079';
  return (
    <>
      <Move as="lift" delay={0.9}>
        <Limb joints={[[34, 62, 14], [-10, 104, 12], [-58, 74, 9]]} fill="#7c2723" />
        <Hand x={-60} y={72} angle={-150} skin={skin} />
      </Move>
      <EmbroideredDress fill="#a83a33" panel="#23201f" />
      <Headscarf fill="#f6e7cf" fold="#e2caa2" skin={skin} />
      <Move as="lift" delay={0.9}>
        <Limb joints={[[-46, 62, 15], [-60, 112, 12], [-84, 66, 9]]} fill="#bd4a40" />
        <g transform="rotate(10 -88 34)">
          <Paper d="M-99 4h20a4 4 0 0 1 4 4v42a4 4 0 0 1-4 4h-20a4 4 0 0 1-4-4v-42a4 4 0 0 1 4-4Z" fill={INK} />
          <circle cx="-96" cy="13" r="3" fill="#7ea6b5" />
        </g>
        <Hand x={-85} y={62} angle={-100} skin={skin} />
      </Move>
    </>
  );
}

export function AbuKhalil() {
  const skin = '#c58a5d';
  const hair = '#7b756f';
  return (
    <>
      <Limb joints={[[-30, 60, 13], [-62, 82, 11], [-88, 70, 8.5]]} fill="#ddcfb4" />
      <Hand x={-88} y={69} angle={-165} skin={skin} />
      <ShirtAndApron />
      <Paper d={NECK} fill="#a96d43" />
      <Paper d={FACE} fill={skin} />
      <Paper d="M-30-28C-38-66 0-72 12-64C36-60 38-28 28-4C22-12 22-26 18-36C4-30-16-32-30-28Z" fill={hair} />
      <Paper d="M-28 11C-20 2-12 2-7 7C-1 2 8 3 15 13C6 19-2 17-7 13C-12 18-20 18-28 11Z" fill={hair} />
      <Move as="lift" delay={1}>
        <Limb joints={[[46, 64, 16], [14, 122, 13], [-64, 112, 9.5]]} fill={SHIRT} />
        <Hand x={-68} y={111} angle={-176} skin={skin} mirrored />
      </Move>
    </>
  );
}

export function ShopKeeper() {
  const hair = '#241a16';
  return (
    <>
      <ShirtAndApron />
      <Paper d={NECK} fill="#8a5836" />
      <Paper d={FACE} fill="#a9714a" />
      <Paper d="M-29-2C-24 8-12 6-6 5C6 6 18 2 24-14C31-6 28 32-2 38C-22 36-30 18-29-2Z" fill={hair} />
      <Paper d="M-31-26C-40-62-6-74 12-66C38-60 38-30 27-6C22-14 22-26 18-36C4-28-16-30-31-26Z" fill={hair} />
    </>
  );
}

export function ShopKeeperArm() {
  return (
    <>
      <Limb joints={[[-44, 62, 15], [-60, 104, 12], [-98, 48, 9]]} fill={SHIRT} />
      <Hand x={-100} y={45} angle={-125} skin="#a9714a" />
    </>
  );
}

export function Salma() {
  return (
    <>
      <EmbroideredDress fill="#cf5a44" panel="#7c2f3a" />
      <Headscarf fill="#e3a63f" fold="#c98a27" skin="#efbf9a" />
      <Paper d="M44 88C58 84 74 86 78 96L82 146C68 154 50 154 38 148Z" fill="#6b4a2c" />
    </>
  );
}

export function SalmaArm() {
  return (
    <>
      <Limb joints={[[-44, 62, 15], [-46, 116, 12], [-72, 118, 9]]} fill="#e07560" />
      <Hand x={-73} y={118} angle={178} skin="#efbf9a" mirrored />
    </>
  );
}

export function Dana() {
  return (
    <>
      <Paper d="M-4-68C36-70 44-30 40 4C38 30 48 50 40 76C22 88-4 80-8 50Z" fill="#3f2317" />
      <Paper d={BODY} fill="#3e8582" />
      <Stitches xs={[-54, -36, -18, 0, 18, 36, 54]} y={150} scale={0.85} fill="#f3dcb8" />
      <Stitches xs={[-45, -27, -9, 9, 27, 45]} y={166} scale={0.5} fill={GOLD} />
      <Paper d={NECK} fill="#c78960" />
      <Paper d={FACE} fill="#eab58e" />
      <Paper d="M-30-24C-40-62-4-76 14-66C40-58 40-22 32 2C28 20 34 34 28 52C18 48 14 30 20 8C24-8 22-26 14-40C4-28-16-24-30-24Z" fill="#54301f" />
    </>
  );
}

export function DanaArm() {
  return (
    <>
      <Limb joints={[[-44, 62, 15], [-46, 108, 12], [-66, 92, 9]]} fill="#57a09c" />
      <Hand x={-67} y={91} angle={-170} skin="#eab58e" mirrored />
    </>
  );
}

/** Seen from behind, because donations are private. */
export function Recipient() {
  return (
    <>
      <Limb joints={[[42, 62, 15], [62, 104, 12], [88, 92, 9]]} fill="#a08c6f" />
      <Paper d={BODY} fill="#c9b697" />
      <Paper d="M-3 44H3L4 226H-4Z" fill="#b7a383" />
      <Paper d="M-16-10V24H16V-10Z" fill="#a8714c" />
      <Paper d="M-24-28C-26-6-16 6 0 6C16 6 26-6 24-28Z" fill="#2a1d17" />
      <Paper d="M-27-24C-31-58-14-70 0-70C14-70 31-58 27-24C10-18-10-18-27-24Z" fill="#8c3f4d" />
      <Paper d="M-29-32C-12-25 12-25 29-32L27-18C12-11-12-11-27-18Z" fill="#b7697a" />
      <Paper d="M-8-74a8 8 0 1 0 16 0a8 8 0 1 0-16 0Z" fill="#f0dcc9" />
      <Stitches xs={[-16, 0, 16]} y={-44} scale={0.55} fill="#f3dcb8" />
      <Paper d="M12 20L30 14L40 84L20 88Z" fill="#c8862a" />
      <Paper d="M-34 10C-16-2 16-2 34 10C40 22 24 34 0 34C-24 34-40 22-34 10Z" fill="#e3a63f" />
    </>
  );
}

export function RecipientHand() {
  return <Hand x={90} y={91} angle={8} skin="#b98560" />;
}
