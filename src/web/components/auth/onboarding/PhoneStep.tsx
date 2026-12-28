import { GoogleAccess } from '@web/components/auth/GoogleAccess';
import { useId } from 'react';
import { Check } from 'lucide-react';
import { parsePalestinePhone } from '@shared/arabic/normalize';
import { ErrorBanner } from '@web/components/admin/Banners';
import { BIG_BUTTON, StepActions } from '@web/components/auth/onboarding/OnboardingFrame';
import type { SignInState } from '@web/components/auth/use-sign-in';
import { Button, CONTROL_CLASS } from '@web/components/ui';
import { cn } from '@web/lib/cn';
import { normalizeDigits } from '@web/lib/formatters';

const MIN_PHONE_DIGITS = 9;

const phoneDigits = (phone: string) => normalizeDigits(phone).replace(/\D/g, '').length;

/** Shows that the number is complete. The active button already tells screen readers, so this stays silent. */
function CompleteMark() {
  return (
    <span
      aria-hidden="true"
      data-slot="number-complete"
      className="pointer-events-none absolute inset-y-0 right-3.5 my-auto grid size-7 place-items-center rounded-full bg-brand text-white motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-75 motion-safe:duration-200 motion-safe:ease-out-strong"
    >
      <Check className="size-4" strokeWidth={3} />
    </span>
  );
}

/** Opens in a new tab, so a number that is already typed is not lost. */
function LegalLink({ to, children }: { to: string; children: string }) {
  return <a href={to} target="_blank" rel="noreferrer" className="font-semibold text-ink underline">{children}</a>;
}

/** Step 1: the phone number. The heading is the field's label, so there is one line to read. */
export function PhoneStep({ s, onOpenStory }: { s: SignInState; onOpenStory: () => void }) {
  const inputId = useId();
  const hintId = useId();
  const digits = phoneDigits(s.phone);
  const complete = parsePalestinePhone(s.phone) !== null;
  const showHint = digits > 0 && !complete;
  return (
    <form
      className="flex flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (complete && !s.request.isPending) s.request.mutate();
      }}
    >
      <GoogleAccess />
      <h1 className="text-display font-bold text-ink">
        <label htmlFor={inputId}>رقم هاتفك</label>
      </h1>
      <div className="relative mt-6">
        <input
          id={inputId}
          ref={s.phoneInput}
          type="tel"
          dir="ltr"
          inputMode="tel"
          autoComplete="tel"
          placeholder="059 123 4567"
          aria-describedby={showHint ? hintId : undefined}
          value={s.phone}
          onChange={(e) => s.setPhone(e.target.value)}
          className={cn(CONTROL_CLASS, 'h-14 rounded-tile pr-[56px] text-[min(1.375rem,7vw)]! tracking-wide tabular-nums')}
        />
        {complete && <CompleteMark />}
      </div>
      {showHint && (
        <p id={hintId} className="mt-2 text-caption text-ink-muted">
          {digits < MIN_PHONE_DIGITS ? (
            <>اكتب الرقم كاملاً، مثل <bdi dir="ltr">0591234567</bdi></>
          ) : (
            <>أدخل رقماً فلسطينياً صالحاً، مثل <bdi dir="ltr">0591234567</bdi> أو <bdi dir="ltr">+970591234567</bdi></>
          )}
        </p>
      )}
      <ErrorBanner className="mt-4" message={s.request.error?.message} />
      <Button variant="ghost" onClick={onOpenStory} className="mt-4 self-start">كيف يعمل السوق؟</Button>
      <StepActions>
        <Button type="submit" disabled={!complete || s.request.isPending} className={BIG_BUTTON}>
          {s.request.isPending ? 'جارٍ الإرسال…' : 'متابعة'}
        </Button>
        <p className="text-center text-caption text-ink-muted">
          بالمتابعة توافق على <LegalLink to="/terms">شروط الاستخدام</LegalLink> و<LegalLink to="/privacy">سياسة الخصوصية</LegalLink>
        </p>
      </StepActions>
    </form>
  );
}
