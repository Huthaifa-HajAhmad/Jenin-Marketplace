import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { MIN_PASSWORD_LENGTH } from '@shared/contracts/password';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { PasswordInput } from '@web/components/auth/PasswordInput';
import { Button, Disclosure, Field } from '@web/components/ui';
import { choosePassword } from '@web/lib/api';

/** On an admin's account page: a new password, allowed only with the current one. */
export function ChangePassword() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const change = useMutation({
    mutationFn: () => choosePassword({ password, currentPassword }),
    onSuccess: () => {
      setCurrentPassword('');
      setPassword('');
    },
  });
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    change.mutate();
  }
  return (
    <Disclosure label="تغيير كلمة السر">
      <form onSubmit={handleSubmit} className="space-y-4 pb-2">
        <Field label="كلمة السر الحالية">
          {(control) => <PasswordInput {...control} autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />}
        </Field>
        <Field label="كلمة السر الجديدة" hint={`${MIN_PASSWORD_LENGTH} أحرف على الأقل، من دون رقم هاتفك.`}>
          {(control) => <PasswordInput {...control} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <ErrorBanner message={change.error?.message} />
        {change.isSuccess && <NoticeBanner>تغيّرت كلمة السر، وخرجت الأجهزة الأخرى من حسابك.</NoticeBanner>}
        <Button type="submit" disabled={change.isPending || !currentPassword || password.length < MIN_PASSWORD_LENGTH} fullWidthOnMobile>
          {change.isPending ? 'جارٍ الحفظ…' : 'حفظ كلمة السر'}
        </Button>
      </form>
    </Disclosure>
  );
}
