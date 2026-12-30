import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MIN_PASSWORD_LENGTH } from '@shared/contracts/password';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { PasswordInput } from '@web/components/auth/PasswordInput';
import { Button, Disclosure, Field } from '@web/components/ui';
import { choosePassword, type fetchMe } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** On an admin's account page: creates a first fallback password or changes an existing one. */
export function ChangePassword({ hasPassword = true }: { hasPassword?: boolean }) {
  const qc = useQueryClient();
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [savedAsInitial, setSavedAsInitial] = useState(false);
  const change = useMutation({
    mutationFn: (vars: { initial: boolean }) =>
      choosePassword(vars.initial ? { password } : { password, currentPassword }),
    onSuccess: (_, vars) => {
      setSavedAsInitial(vars.initial);
      setCurrentPassword('');
      setPassword('');
      qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (current) =>
        current?.user
          ? { ...current, user: { ...current.user, hasPassword: true, needsPassword: false } }
          : current);
    },
  });
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    change.mutate({ initial: !hasPassword });
  }
  const missingCurrent = hasPassword && !currentPassword;
  return (
    <Disclosure label={hasPassword ? 'تغيير كلمة السر' : 'تعيين كلمة سر احتياطية'}>
      <form onSubmit={handleSubmit} className="space-y-4 pb-2">
        {hasPassword && (
          <Field label="كلمة السر الحالية">
            {(control) => <PasswordInput {...control} autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />}
          </Field>
        )}
        <Field label="كلمة السر الجديدة" hint={`${MIN_PASSWORD_LENGTH} أحرف على الأقل، من دون رقم هاتفك.`}>
          {(control) => <PasswordInput {...control} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <ErrorBanner message={change.error?.message} />
        {change.isSuccess && (
          <NoticeBanner>
            {savedAsInitial ? 'تم حفظ كلمة السر بنجاح.' : 'تغيّرت كلمة السر، وخرجت الأجهزة الأخرى من حسابك.'}
          </NoticeBanner>
        )}
        <Button type="submit" disabled={change.isPending || missingCurrent || password.length < MIN_PASSWORD_LENGTH} fullWidthOnMobile>
          {change.isPending ? 'جارٍ الحفظ…' : 'حفظ كلمة السر'}
        </Button>
      </form>
    </Disclosure>
  );
}
