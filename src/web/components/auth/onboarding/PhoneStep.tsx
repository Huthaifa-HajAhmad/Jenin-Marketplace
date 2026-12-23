import { useId } from 'react';
import { parsePalestinePhone } from '@shared/arabic/normalize';
import { ErrorBanner } from '@web/components/admin/Banners';
import { BIG_BUTTON, StepActions } from '@web/components/auth/onboarding/OnboardingFrame';
import type { SignInState } from '@web/components/auth/use-sign-in';
import { Button, CONTROL_CLASS } from '@web/components/ui';
import { cn } from '@web/lib/cn';
import { normalizeDigits } from '@web/lib/formatters';

const MIN_PHONE_DIGITS = 9;

const phoneDigits = (phone: string) => normalizeDigits(phone).replace(/\D/g, '').length;

/** Step 1: the phone number. The heading is the field's label, so there is one line to read. */
export function PhoneStep({ s }: { s: SignInState }) {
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
      <h1 className="m-0 text-display font-bold text-ink">
        <label htmlFor={inputId}>رقم هاتفك</label>
      </h1>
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
        className={cn(CONTROL_CLASS, 'mt-6 h-14 rounded-tile text-[1.375rem] tracking-wide tabular-nums')}
      />
      {showHint && (
        <p id={hintId} className="m-0 mt-2 text-caption text-ink-muted">
          {digits < MIN_PHONE_DIGITS ? (
            <>اكتب الرقم كاملاً، مثل <bdi dir="ltr">0591234567</bdi></>
          ) : (
            <>أدخل رقماً فلسطينياً صالحاً، مثل <bdi dir="ltr">0591234567</bdi> أو <bdi dir="ltr">+970591234567</bdi></>
          )}
        </p>
      )}
      <ErrorBanner className="mt-4" message={s.request.error?.message} />
      <StepActions>
        <Button type="submit" disabled={!complete || s.request.isPending} className={BIG_BUTTON}>
          {s.request.isPending ? 'جارٍ الإرسال…' : 'متابعة'}
        </Button>
      </StepActions>
    </form>
  );
}
