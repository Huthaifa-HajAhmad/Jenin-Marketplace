import { Crease, INK, Paper, WHITE } from '@web/components/auth/story/paper';

const RED = '#a62f2a';
const THREAD = '#ffd9a0';

export function Hanger({ stroke }: { stroke: string }) {
  return <Crease d="M0-4V-13a5 5 0 1 1 6-5M-25 8L0-5L25 8" stroke={stroke} width={3} />;
}

/** The embroidered dress of the first and third scenes. */
export function Dress() {
  return (
    <>
      <Paper d="M-13 0L-32 9L-47 44L-30 51L-22 36C-20 48-20 56-20 62C-26 86-34 110-42 132C-16 143 16 143 42 132C34 110 26 86 20 62C20 56 20 48 22 36L30 51L47 44L32 9L13 0C8 9-8 9-13 0Z" fill="#2a2221" />
      <path d="M20 62C26 86 34 110 42 132C34 136 26 138 18 139C16 112 14 86 10 64Z" opacity=".25" />
      <path d="M-11 12h22v37h-22z" fill={RED} />
      <Crease d="M-11 13l5.500 6l-5.500 6l5.500 6l-5.500 6l5.500 6l-5.500 6M11 13l-5.500 6l5.500 6l-5.500 6l5.500 6l-5.500 6l5.500 6M0 15l4 5l-4 5l-4-5zM0 27l4 5l-4 5l-4-5zM0 39l4 4l-4 4l-4-4z" stroke={THREAD} width={1.4} />
      <path d="M-39 121C-14 131 14 131 39 121L42 131C16 141-16 141-42 131Z" fill={RED} />
      <Crease d="M-37 124l4 4l4-2l4 4l4-3l4 4l4-3l4 3l5-3l4 3l5-3l4 3l4-4l4 3l4-4l4 2l4-4l4 2l3-4" stroke={THREAD} width={1.3} />
      <path d="M-45 40l15 7M45 40l-15 7" stroke={RED} strokeWidth="5" />
      <path d="M-20 62H20" stroke={RED} strokeWidth="3" />
      <Crease d="M-12 68C-14 88-19 104-24 118M3 68C3 88 3 104 2 122M14 68C16 86 20 102 24 116" opacity={0.13} />
    </>
  );
}

export function Jacket({ fill }: { fill: string }) {
  return (
    <>
      <Paper d="M-13 0C-22 3-29 5-32 10C-38 30-41 52-42 74L-27 76L-23 46V90H23V46L27 76L42 74C41 52 38 30 32 10C29 5 22 3 13 0L0 13Z" fill={fill} />
      <path d="M23 46V90H8C12 66 12 36 9 12L13 0C22 3 29 5 32 10C38 30 41 52 42 74L27 76Z" opacity=".14" />
      <Crease d="M0 13V90M-13 0L-10 22L0 13L10 22L13 0M-18 62h11M7 62h11" stroke="#000" opacity={0.32} width={2.2} />
      <Crease d="M-32 14C-36 34-38 52-38 68" opacity={0.22} width={2.2} />
    </>
  );
}

export function Coat() {
  return (
    <>
      <Paper d="M-54-16C-30-28 24-30 54-18C62-6 62 12 57 24C52 48 40 70 30 82C8 90-22 88-36 78C-48 60-58 30-60 6C-60-4-58-12-54-16Z" fill="#e9ae48" />
      <Paper d="M-24-25C-10-35 16-35 28-26C22-13-14-11-24-25Z" fill="#8d5810" />
      <Paper d="M-24-25C-30-8-20 8-4 14C-10-2-12-12-24-25Z" fill="#f6cd80" />
      <Paper d="M28-26C32-8 20 8-4 14C8 0 16-12 28-26Z" fill="#f6cd80" />
      <Crease d="M-4 14C-2 38-4 62-8 87" stroke="#a86c17" width={2.5} />
      {[30, 48, 66].map((y) => <circle key={y} cx="4" cy={y} r="3" fill="#8d5810" />)}
    </>
  );
}

/** A paper bag with the shop's sign on it and the dress showing at the top. */
export function ShoppingBag() {
  return (
    <>
      <Paper d="M-34 10L-30 90H30L34 10Z" fill={WHITE} />
      <path d="M12 10L14 90H30L34 10Z" opacity=".08" />
      <path d="M-30 12C-20-8-6 6 0 4C10-8 24-4 30 12Z" fill="#2a2221" />
      <Crease d="M-12 4l5 5l5-5l5 5l5-5" stroke="#d6493f" width={3} />
      <Crease d="M-15 12C-16-20 16-20 15 12" stroke="#e8e2d6" width={4.5} />
      <path d="M-34 10H34" stroke="#ddd5c6" strokeWidth="3" />
      <g transform="translate(-18 30) scale(.9)">
        <path d="M11 15.500h18l1.600 16a2 2 0 0 1-2 2.200H11.400a2 2 0 0 1-2-2.200Z" fill={INK} />
        <Crease d="M15.500 15.500v-2.200a4.500 4.500 0 0 1 9 0v2.200" stroke={INK} width={2.2} />
      </g>
    </>
  );
}
