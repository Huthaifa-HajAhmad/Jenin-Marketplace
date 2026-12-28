import { useId, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { parsePalestinePhone } from '@shared/arabic/normalize';
import { ErrorBanner } from '@web/components/admin/Banners';
import { GoogleMark } from '@web/components/auth/GoogleAccess';
import { AvatarHero } from '@web/components/auth/onboarding/hero-glyphs';
import { markWelcomePending } from '@web/components/auth/onboarding/is-onboarding';
import {
  BIG_BUTTON, OnboardingFrame, StepActions, StepHeading,
} from '@web/components/auth/onboarding/OnboardingFrame';
import {
  AdultCheck, CompleteMark, LegalLink, TownPicker,
} from '@web/components/auth/onboarding/profile-fields';
import { OTHER_TOWN } from '@web/components/auth/towns';
import { useEnterAccount } from '@web/components/auth/use-enter-account';
import { focusFirstInvalid } from '@web/components/listings/create/draft-errors';
import { Button, CONTROL_CLASS, Field, Input } from '@web/components/ui';
import { completeGoogleSignUp } from '@web/lib/api';
import { cn } from '@web/lib/cn';
import { normalizeDigits } from '@web/lib/formatters';
import { ApiError, clearPendingGoogleState, type PendingGoogleState } from '@web/lib/http';

const MIN_PHONE_DIGITS = 9;
const phoneDigits = (phone: string) => normalizeDigits(phone).replace(/\D/g, '').length;

/** Single-step profile completion after Google sign-in, with no WhatsApp verification step. */
export function GoogleProfileStep({
  pendingGoogle,
  onCancel,
  onSwitchToPhoneLink,
  closable,
}: {
  pendingGoogle: PendingGoogleState;
  onCancel: () => void;
  onSwitchToPhoneLink: (phone: string) => void;
  closable: boolean;
}) {
  const navigate = useNavigate();
  const enterAccount = useEnterAccount();
  const formRef = useRef<HTMLFormElement>(null);
  const phoneId = useId();
  const hintId = useId();
  const [aliasName, setAliasName] = useState(pendingGoogle.suggestedName ?? '');
  const [phone, setPhone] = useState('');
  const [town, setTown] = useState('');
  const [otherTown, setOtherTown] = useState('');
  const [isAdult, setIsAdult] = useState(false);
  const [attempted, setAttempted] = useState(false);

  const area = (town === OTHER_TOWN ? otherTown : town).trim();
  const digits = phoneDigits(phone);
  const phoneComplete = parsePalestinePhone(phone) !== null;
  const showPhoneHint = digits > 0 && !phoneComplete;

  const save = useMutation({
    mutationFn: () =>
      completeGoogleSignUp({
        aliasName: aliasName.trim(),
        area,
        phone: phone.trim(),
        isAdultConfirmed: true,
      }),
    onSuccess: (res) => {
      clearPendingGoogleState();
      if (res.user?.id) markWelcomePending(res.user.id);
      enterAccount(res);
      navigate('/auth', { replace: true, state: { welcome: true } });
    },
    onError: (err) => {
      if (err instanceof ApiError && (err.status === 401 || err.code === 'GOOGLE_ALREADY_LINKED')) {
        clearPendingGoogleState();
      }
    },
  });

  const phoneTaken = save.error instanceof ApiError && save.error.code === 'PHONE_ALREADY_REGISTERED';
  const sessionEnded =
    save.error instanceof ApiError &&
    (save.error.status === 401 || save.error.code === 'GOOGLE_ALREADY_LINKED' || save.error.status === 410);
  const nameInvalid = aliasName.trim().length < 2;
  const townInvalid = area.length < 2 || area === OTHER_TOWN;
  const hasInvalid = nameInvalid || !phoneComplete || townInvalid || !isAdult;
  const canSubmit = !save.isPending && !sessionEnded;

  return (
    <OnboardingFrame hero={<AvatarHero name={aliasName} area={area} />} step={2} stepKey="google-profile" closable={closable}>
      <form
        ref={formRef}
        noValidate
        className="flex flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canSubmit) return;
          setAttempted(true);
          if (hasInvalid) {
            window.setTimeout(() => formRef.current && focusFirstInvalid(formRef.current));
            return;
          }
          save.mutate();
        }}
      >
        <StepHeading title="أكمل بياناتك" />
        {!sessionEnded && (
          <div
            role="status"
            className="mt-4 space-y-1 rounded-tile bg-brand-soft/75 p-3.5 ring-1 ring-inset ring-brand-line"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-caption font-semibold text-brand">
                <GoogleMark className="size-4 shrink-0" />
                <span>تم التحقق من حساب Google</span>
              </div>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-11 shrink-0 text-caption font-semibold text-ink underline underline-offset-4 lg:min-h-0"
              >
                إلغاء
              </button>
            </div>
            {pendingGoogle.label && (
              <p className="truncate text-caption font-medium text-ink">
                <bdi dir="ltr">{pendingGoogle.label}</bdi>
              </p>
            )}
          </div>
        )}
        <Field label="الاسم الظاهر للمشترين" error={attempted && nameInvalid ? 'اكتب اسماً من حرفين على الأقل.' : undefined} className="mt-5">
          {(control) => (
            <Input
              {...control}
              autoComplete="nickname"
              placeholder="أم محمد"
              value={aliasName}
              onChange={(e) => setAliasName(e.target.value)}
              className="h-12"
            />
          )}
        </Field>
        <div className="mt-5">
          <label htmlFor={phoneId} className="mb-1.5 block text-subhead font-medium text-ink">
            رقم الهاتف
          </label>
          <div className="relative">
            <input
              id={phoneId}
              type="tel"
              dir="ltr"
              inputMode="tel"
              autoComplete="tel"
              placeholder="059 123 4567"
              aria-invalid={attempted && !phoneComplete ? true : undefined}
              aria-describedby={showPhoneHint || (attempted && !phoneComplete) ? hintId : undefined}
              value={phone}
              onChange={(e) => {
                if (save.error) save.reset();
                setPhone(e.target.value);
              }}
              className={cn(CONTROL_CLASS, 'h-12 rounded-tile pr-[52px] tracking-wide tabular-nums')}
            />
            {phoneComplete && <CompleteMark />}
          </div>
          {showPhoneHint ? (
            <p id={hintId} className="mt-1.5 text-caption text-ink-muted">
              {digits < MIN_PHONE_DIGITS ? (
                <>اكتب الرقم كاملاً، مثل <bdi dir="ltr">0591234567</bdi></>
              ) : (
                <>أدخل رقماً فلسطينياً صالحاً، مثل <bdi dir="ltr">0591234567</bdi> أو <bdi dir="ltr">+970591234567</bdi></>
              )}
            </p>
          ) : attempted && !phoneComplete ? (
            <p id={hintId} role="alert" className="mt-1.5 text-caption font-medium text-danger">
              أدخل رقم هاتف فلسطينياً صالحاً.
            </p>
          ) : null}
        </div>
        <TownPicker town={town} setTown={setTown} otherTown={otherTown} setOtherTown={setOtherTown} error={attempted && townInvalid ? 'اختر بلدتك للمتابعة.' : undefined} />
        <AdultCheck checked={isAdult} onChange={setIsAdult} error={attempted && !isAdult ? 'يرجى تأكيد أن عمرك 18 عاماً أو أكثر.' : undefined} />
        <ErrorBanner className="mt-3" message={save.error?.message} />
        {phoneTaken && (
          <Button
            type="button"
            variant="secondary"
            className="mt-3 w-full"
            onClick={() => onSwitchToPhoneLink(phone)}
          >
            المتابعة برقم الهاتف لربط الحساب
          </Button>
        )}
        {sessionEnded && (
          <Button
            type="button"
            variant="secondary"
            className="mt-3 w-full"
            onClick={onCancel}
          >
            العودة للدخول بحساب Google
          </Button>
        )}
        <StepActions>
          <Button type="submit" disabled={!canSubmit} className={BIG_BUTTON}>
            {save.isPending ? 'جارٍ الحفظ…' : 'ابدأ التسوق'}
          </Button>
          <p className="text-center text-caption text-ink-muted">
            بالمتابعة توافق على <LegalLink to="/terms">شروط الاستخدام</LegalLink> و<LegalLink to="/privacy">سياسة الخصوصية</LegalLink>
          </p>
        </StepActions>
      </form>
    </OnboardingFrame>
  );
}
