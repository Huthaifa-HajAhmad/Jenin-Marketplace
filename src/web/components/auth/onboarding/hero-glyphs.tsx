import { Check, CheckCheck, UserRound } from 'lucide-react';
import { StitchRing } from '@web/components/auth/onboarding/tatreez';
import { BrandMark } from '@web/components/ui/BrandMark';
import { APP_SHORT_NAME_AR } from '@web/lib/navigation';

/** Step 1: who you are signing in to. */
export function BrandHero() {
  return (
    <>
      <BrandMark className="size-16 drop-shadow-[0_10px_18px_rgb(0_0_0/0.25)]" />
      <p className="m-0 text-title font-bold">{APP_SHORT_NAME_AR}</p>
    </>
  );
}

/**
 * Step 2: a chat bubble that shows what is about to happen. Its two ticks stay grey while
 * we wait, like an unread WhatsApp message.
 */
export function MessageHero({ text }: { text: string }) {
  return (
    <div className="flex items-end gap-2 rounded-2xl rounded-es-sm bg-white px-4 py-3 text-subhead font-medium text-ink shadow-[0_12px_28px_-12px_rgb(0_0_0/0.45)]">
      <span>{text}</span>
      <CheckCheck className="size-4 shrink-0 text-ink/30" aria-hidden="true" />
    </div>
  );
}

/** Step 3: the visitor's initial fills the circle as they type their name. */
export function AvatarHero({ name, area }: { name: string; area: string }) {
  const initial = name.trim().charAt(0);
  return (
    <>
      <div className="grid size-20 place-items-center rounded-full bg-white text-[2rem] leading-none font-bold text-brand shadow-[0_12px_28px_-12px_rgb(0_0_0/0.45)]">
        {initial || <UserRound className="size-9" aria-hidden="true" />}
      </div>
      <p className="m-0 min-h-6 text-subhead text-white/85">{area}</p>
    </>
  );
}

/** The welcome: a check mark inside a ring of cross-stitches. */
export function SealHero() {
  return (
    <div className="relative grid size-36 place-items-center">
      <StitchRing className="absolute inset-0 text-white/45 motion-safe:animate-[spin_60s_linear_infinite]" />
      <div className="grid size-24 place-items-center rounded-full bg-white text-brand motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-500">
        <Check className="size-11" strokeWidth={2.6} aria-hidden="true" />
      </div>
    </div>
  );
}

/** The WhatsApp speech-bubble outline, drawn as a plain glyph without the brand logo. */
export function WhatsappGlyph({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
      <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
    </svg>
  );
}
