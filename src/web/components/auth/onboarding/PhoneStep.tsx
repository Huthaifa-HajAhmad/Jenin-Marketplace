import { useId } from 'react';
import { Check } from 'lucide-react';
import { parsePalestinePhone } from '@shared/arabic/normalize';
import { ErrorBanner } from '@web/components/admin/Banners';
import { GoogleAccess, GoogleMark } from '@web/components/auth/GoogleAccess';
import { BIG_BUTTON } from '@web/components/auth/onboarding/OnboardingFrame';
import type { SignInState } from '@web/components/auth/use-sign-in';
import { Button, CONTROL_CLASS } from '@web/components/ui';
import { cn } from '@web/lib/cn';
import { normalizeDigits } from '@web/lib/formatters';
import { readInviteToken, type PendingGoogleState } from '@web/lib/http';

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
export function PhoneStep({
  s,
  onOpenStory,
  pendingGoogle = null,
  onCancelPendingGoogle,
  onPendingGoogle,
}: {
  s: SignInState;
  onOpenStory: () => void;
  pendingGoogle?: PendingGoogleState | null;
  onCancelPendingGoogle?: () => void;
  onPendingGoogle?: (pending: PendingGoogleState) => void;
}) {
  const inputId = useId();
  const hintId = useId();
  const digits = phoneDigits(s.phone);
  const complete = parsePalestinePhone(s.phone) !== null;
  const showHint = digits > 0 && !complete;
  const hasInvite = Boolean(readInviteToken());
  return (
    <form
      className="flex flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (complete && !s.request.isPending) s.request.mutate();
      }}
    >
      <h1 className="text-display font-bold text-ink">
        <label htmlFor={inputId}>رقم هاتفك</label>
      </h1>
      {pendingGoogle ? (
        <div
          role="status"
          className="mt-4 space-y-1.5 rounded-tile bg-brand-soft/75 p-3.5 ring-1 ring-inset ring-brand-line"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-caption font-semibold text-brand">
              <GoogleMark className="size-4 shrink-0" />
              <span>تم التحقق من حساب Google</span>
            </div>
            {onCancelPendingGoogle && (
              <button
                type="button"
                onClick={onCancelPendingGoogle}
                className="min-h-11 shrink-0 text-caption font-semibold text-ink underline underline-offset-4 lg:min-h-0"
              >
                إلغاء
              </button>
            )}
          </div>
          {pendingGoogle.label && (
            <p className="truncate text-caption font-medium text-ink">
              <bdi dir="ltr">{pendingGoogle.label}</bdi>
            </p>
          )}
          <p className="text-caption text-ink-muted">
            أدخل رقم هاتفك لإكمال الدخول وربطه تلقائياً.
          </p>
        </div>
      ) : hasInvite ? (
        <p className="mt-4 rounded-tile bg-brand-soft px-3.5 py-2 text-caption font-medium text-brand">
          وصلنا رابط الدعوة. أدخل رقم هاتفك لتأكيد حسابك.
        </p>
      ) : null}
      <div className="relative mt-5">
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
      <div className="mt-5 space-y-2.5">
        <Button type="submit" disabled={!complete || s.request.isPending} className={BIG_BUTTON}>
          {s.request.isPending ? 'جارٍ الإرسال…' : 'متابعة'}
        </Button>
        <Button variant="ghost" onClick={onOpenStory} className="w-full">كيف يعمل السوق؟</Button>
      </div>
      {!pendingGoogle && (
        <div className="mt-4">
          <GoogleAccess onPendingLink={onPendingGoogle} />
        </div>
      )}
      <p className="mt-auto pt-6 text-center text-caption text-ink-muted">
        بالمتابعة توافق على <LegalLink to="/terms">شروط الاستخدام</LegalLink> و<LegalLink to="/privacy">سياسة الخصوصية</LegalLink>
      </p>
    </form>
  );
}
