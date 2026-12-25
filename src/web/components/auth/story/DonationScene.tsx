import { Coat } from '@web/components/auth/story/clothes';
import { CREAM, Move, Paper, Place, Thread, WHITE } from '@web/components/auth/story/paper';
import { Dana, DanaArm, Recipient, RecipientHand } from '@web/components/auth/story/people';

const ROOFS = '#583e5e';
const STARS = [[56, 112], [108, 82], [290, 90], [362, 116], [34, 172], [262, 128]] as const;

function NightTown() {
  return (
    <>
      <Move as="fade" delay={0.1}>
        <Paper d="M212 76A38 38 0 1 0 236 124A33 33 0 0 1 212 76Z" fill="#f6e3b8" />
        <path d="M-200 372V262H-20V236H30V210H72V252H112V228H150V262H186V282H232V246H262V218H300V256H340V232H390V262H590V372Z" fill={ROOFS} />
        <path d="M168 262V196a9 9 0 0 1 18 0V282Z" fill={ROOFS} />
        <path d="M177 186V174" stroke={ROOFS} strokeWidth="3" />
        <path d="M44 226h9v12h-9zM124 244h9v11h-9zM206 262h9v11h-9zM272 232h9v12h-9zM354 246h9v12h-9zM88 262h8v10h-8z" fill="#f2c56b" />
      </Move>
      {STARS.map(([x, y], i) => (
        <Move key={x} as="pop" delay={0.3 + i * 0.1}>
          <path d={`M${x} ${y - 5}l1.500 3.500l3.500 1.500l-3.500 1.500l-1.500 3.500l-1.500-3.500l-3.500-1.500l3.500-1.500z`} fill={CREAM} />
        </Move>
      ))}
    </>
  );
}

export function DonationScene() {
  return (
    <>
      <NightTown />
      <path d="M-200 372H590V480H-200Z" fill="#4b3451" />
      <Thread d="M592 330C530 350 432 276 392 330C352 384 290 388 200 386S60 386 40 372" />
      <Move as="from-right" delay={0.2}><Place x={314} y={206} scale={0.92}><Dana /></Place></Move>
      <Move as="from-left" delay={0.2}><Place x={78} y={206} scale={0.92}><Recipient /></Place></Move>
      <Move as="give-coat" delay={1}><Place x={206} y={282} scale={0.8}><Coat /></Place></Move>
      <Place x={314} y={206} scale={0.92}><DanaArm /></Place>
      <Place x={78} y={206} scale={0.92}><RecipientHand /></Place>
      <Move as="pop" delay={2.2}>
        <path transform="translate(200 214)" d="M0 17c-24-16-19-33-8-33c5 0 8 5 8 7c0-2 3-7 8-7c11 0 16 17-8 33z" fill={WHITE} />
      </Move>
    </>
  );
}
