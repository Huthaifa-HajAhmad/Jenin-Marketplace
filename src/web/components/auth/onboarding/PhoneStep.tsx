import { useId } from 'react';
import { parsePalestinePhone } from '@shared/arabic/normalize';
import { ErrorBanner } from '@web/components/admin/Banners';
import { GoogleMark } from '@web/components/auth/GoogleAccess';
import { BIG_BUTTON } from '@web/components/auth/onboarding/OnboardingFrame';
import { CompleteMark, LegalLink } from '@web/components/auth/onboarding/profile-fields';
import type { SignInState } from '@web/components/auth/use-sign-in';
import { Button, CONTROL_CLASS } from '@web/components/ui';
import { cn } from '@web/lib/cn';
import { normalizeDigits } from '@web/lib/formatters';
import { readInviteToken, type PendingGoogleState } from '@web/lib/http';
import { useMe } from '@web/lib/use-shell';

const MIN_PHONE_DIGITS = 9;

const phoneDigits = (phone: string) => normalizeDigits(phone).replace(/\D/g, '').length;

/** Step 1: the phone number. The heading is the field's label, so there is one line to read. */
export function PhoneStep({
  s,
  onOpenStory,
  pendingGoogle = null,
  onCancelPendingGoogle,
  onBackToGoogle,
}: {
  s: SignInState;
  onOpenStory: () => void;
  pendingGoogle?: PendingGoogleState | null;
  onCancelPendingGoogle?: () => void;
  onBackToGoogle?: () => void;
}) {
  const { data: meData } = useMe();
  const hasGoogle = Boolean(meData?.googleClientId);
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
      {pendingGoogle && !hasInvite ? (
        <>
          <h1 className="text-display font-bold text-ink">ربط حسابك الحالي</h1>
          <label htmlFor={inputId} className="sr-only">رقم هاتفك</label>
        </>
      ) : (
        <h1 className="text-display font-bold text-ink">
          <label htmlFor={inputId}>رقم هاتفك</label>
        </h1>
      )}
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
            {hasInvite
              ? 'أدخل رقم هاتفك للمتابعة وتأكيد ربط حساب Google.'
              : 'حساب Google هذا غير مسجّل في السوق بعد. إذا كان لديك حساب سابق أو حساب إدارة، أدخل رقم هاتفك لربطه؛ وللتسجيل كمشترك جديد افتح رابط الدعوة أولاً.'}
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
        {!pendingGoogle && hasGoogle && onBackToGoogle && (
          <Button variant="ghost" onClick={onBackToGoogle} className="w-full">
            العودة للدخول بحساب Google
          </Button>
        )}
      </div>
      <p className="mt-auto pt-6 text-center text-caption text-ink-muted">
        بالمتابعة توافق على <LegalLink to="/terms">شروط الاستخدام</LegalLink> و<LegalLink to="/privacy">سياسة الخصوصية</LegalLink>
        {' · '}
        <LegalLink to="/help">المساعدة</LegalLink>
      </p>
    </form>
  );
}
