import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { GoogleMark } from '@web/components/auth/GoogleAccess';
import { AvatarHero } from '@web/components/auth/onboarding/hero-glyphs';
import { markWelcomePending } from '@web/components/auth/onboarding/is-onboarding';
import {
  BIG_BUTTON, OnboardingFrame, StepActions, StepHeading,
} from '@web/components/auth/onboarding/OnboardingFrame';
import {
  AdultCheck, LegalLink, TownPicker,
} from '@web/components/auth/onboarding/profile-fields';
import { OTHER_TOWN } from '@web/components/auth/towns';
import { useEnterAccount } from '@web/components/auth/use-enter-account';
import { focusFirstInvalid } from '@web/components/listings/create/draft-errors';
import { Button, Field, Input } from '@web/components/ui';
import { completeGoogleSignUp } from '@web/lib/api';
import { ApiError, clearPendingGoogleState, type PendingGoogleState } from '@web/lib/http';

/** Single-step profile completion after Google sign-in, with no phone or WhatsApp step. */
export function GoogleProfileStep({
  pendingGoogle,
  onCancel,
  closable,
}: {
  pendingGoogle: PendingGoogleState;
  onCancel: () => void;
  closable: boolean;
}) {
  const navigate = useNavigate();
  const enterAccount = useEnterAccount();
  const formRef = useRef<HTMLFormElement>(null);
  const [aliasName, setAliasName] = useState(pendingGoogle.suggestedName ?? '');
  const [town, setTown] = useState('');
  const [otherTown, setOtherTown] = useState('');
  const [isAdult, setIsAdult] = useState(false);
  const [attempted, setAttempted] = useState(false);

  const area = (town === OTHER_TOWN ? otherTown : town).trim();

  const save = useMutation({
    mutationFn: () =>
      completeGoogleSignUp({
        aliasName: aliasName.trim(),
        area,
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

  const sessionEnded =
    save.error instanceof ApiError &&
    (save.error.status === 401 || save.error.code === 'GOOGLE_ALREADY_LINKED' || save.error.status === 410);
  const nameInvalid = aliasName.trim().length < 2;
  const townInvalid = area.length < 2 || area === OTHER_TOWN;
  const hasInvalid = nameInvalid || townInvalid || !isAdult;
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
        <TownPicker town={town} setTown={setTown} otherTown={otherTown} setOtherTown={setOtherTown} error={attempted && townInvalid ? 'اختر بلدتك للمتابعة.' : undefined} />
        <AdultCheck checked={isAdult} onChange={setIsAdult} error={attempted && !isAdult ? 'يرجى تأكيد أن عمرك 18 عاماً أو أكثر.' : undefined} />
        <ErrorBanner className="mt-3" message={save.error?.message} />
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
