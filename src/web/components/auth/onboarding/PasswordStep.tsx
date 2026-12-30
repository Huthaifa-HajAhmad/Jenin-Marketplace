import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { MIN_PASSWORD_LENGTH } from '@shared/contracts/password';
import { GoogleAccess, GoogleMark } from '@web/components/auth/GoogleAccess';
import { ErrorBanner } from '@web/components/admin/Banners';
import { SentTo } from '@web/components/auth/onboarding/ConfirmStep';
import { BIG_BUTTON, OnboardingFrame, StepActions, StepHeading } from '@web/components/auth/onboarding/OnboardingFrame';
import { PasswordInput } from '@web/components/auth/PasswordInput';
import { useEnterAccount } from '@web/components/auth/use-enter-account';
import { useEndSession } from '@web/components/auth/use-end-session';
import type { SignInState } from '@web/components/auth/use-sign-in';
import { Button, Field } from '@web/components/ui';
import { choosePassword, passwordSignIn, type AuthUser } from '@web/lib/api';
import type { PendingGoogleState } from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';

export function KeyHero() {
  return (
    <div className="grid size-20 place-items-center rounded-full bg-white text-brand shadow-[0_12px_28px_-12px_rgb(0_0_0/0.45)]">
      <KeyRound className="size-9" aria-hidden="true" />
    </div>
  );
}

/** Step 2 for an admin: their own password, with explicit opt-in before linking any pending Google account. */
export function PasswordStep({
  s,
  pendingGoogle = null,
  onCancelPendingGoogle,
}: {
  s: SignInState;
  pendingGoogle?: PendingGoogleState | null;
  onCancelPendingGoogle?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [confirmGoogleLink, setConfirmGoogleLink] = useState(false);
  const confirmationId = pendingGoogle?.confirmationId;
  useEffect(() => {
    setConfirmGoogleLink(false);
  }, [confirmationId]);
  const enterAccount = useEnterAccount();
  const signIn = useMutation({
    mutationFn: () =>
      passwordSignIn({
        phone: s.phone,
        password,
        ...(confirmGoogleLink && confirmationId ? { linkPendingGoogleConfirmation: confirmationId } : {}),
      }),
    onSuccess: enterAccount,
    onError: () => input.current?.select(),
  });
  useEffect(() => input.current?.focus(), []);
  return (
    <form
      className="flex flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (password && !signIn.isPending) signIn.mutate();
      }}
    >
      <StepHeading title={<label htmlFor="admin-password">كلمة السر</label>}>
        <SentTo s={s} />
      </StepHeading>
      {pendingGoogle?.confirmationId && (
        <div role="status" className="mt-4 space-y-2 rounded-tile bg-brand-soft/75 p-3.5 ring-1 ring-inset ring-brand-line">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-caption font-semibold text-brand">
              <GoogleMark className="size-4 shrink-0" />
              <span>حساب Google بانتظار التأكيد</span>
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
          <p className="truncate text-caption font-medium text-ink">
            <bdi dir="ltr">{pendingGoogle.label ?? 'حساب Google'}</bdi>
          </p>
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-caption text-ink">
            <input
              type="checkbox"
              checked={confirmGoogleLink}
              onChange={(e) => setConfirmGoogleLink(e.target.checked)}
              className="size-5 shrink-0 accent-ink"
            />
            ربط حساب Google هذا بحساب الإدارة
          </label>
        </div>
      )}
      {/* Password managers save the password together with this number. */}
      <input type="text" autoComplete="username" value={s.phone} readOnly hidden />
      <div className="mt-6">
        <PasswordInput
          id="admin-password"
          ref={input}
          autoComplete="current-password"
          className="h-14 rounded-tile"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <p className="mt-3 text-caption text-ink-muted">نسيتها؟ اطلب من مدير آخر أن يعيد ضبطها من لوحة الإدارة.</p>
      <ErrorBanner className="mt-4" message={signIn.error?.message} />
      <StepActions>
        <Button type="submit" disabled={!password || signIn.isPending} className={BIG_BUTTON}>
          {signIn.isPending ? 'جارٍ الدخول…' : 'دخول'}
        </Button>
      </StepActions>
    </form>
  );
}

/** After the first sign-in of an admin, or after a reset: next time, the number and this password are enough. */
export function ChoosePasswordStep({ user }: { user: AuthUser }) {
  const qc = useQueryClient();
  const [password, setPassword] = useState('');
  const canSave = password.length >= MIN_PASSWORD_LENGTH;
  const save = useMutation({
    mutationFn: () => choosePassword({ password }),
    onSuccess: () => qc.setQueryData(queryKeys.me(), (old: object | undefined) => ({ ...old, user: { ...user, needsPassword: false, hasPassword: true } })),
  });
  const end = useEndSession();
  return (
    <OnboardingFrame hero={<KeyHero />} stepKey="choose-password" closable={false}>
      <form
        className="flex flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave && !save.isPending) save.mutate();
        }}
      >
        <StepHeading title="اختر كلمة سر">في المرة القادمة تدخل برقمك وكلمة السر أو بحساب Google.</StepHeading>
        <div className="mt-4"><GoogleAccess link /></div>
        <Field label="كلمة السر الجديدة" hint={`${MIN_PASSWORD_LENGTH} أحرف على الأقل، من دون رقم هاتفك.`} className="mt-5">
          {(control) => <PasswordInput {...control} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <ErrorBanner className="mt-4" message={save.error?.message ?? end.error?.message} />
        <StepActions>
          <Button type="submit" disabled={!canSave || save.isPending} className={BIG_BUTTON}>
            {save.isPending ? 'جارٍ الحفظ…' : 'حفظ'}
          </Button>
          <Button variant="ghost" disabled={end.isPending} onClick={() => end.mutate(false)} className="w-full">تسجيل الخروج</Button>
        </StepActions>
      </form>
    </OnboardingFrame>
  );
}
