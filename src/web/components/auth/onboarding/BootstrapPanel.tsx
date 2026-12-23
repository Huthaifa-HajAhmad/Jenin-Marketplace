import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { Button, Field, Input } from '@web/components/ui';
import { bootstrapConfirmOtp } from '@web/lib/api';

/**
 * Lets the very first admin confirm their own sign-in with the setup token. Shown only on
 * /auth#setup, so shoppers never see it. Once confirmed, the automatic check signs in.
 */
export function BootstrapPanel({ reference }: { reference: string }) {
  const [token, setToken] = useState('');
  const confirm = useMutation({
    mutationFn: () => bootstrapConfirmOtp({ reference, token }),
    onSuccess: () => setToken(''),
  });
  return (
    <details className="mt-4 rounded-tile bg-sunken p-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-subhead font-semibold text-ink">
        تأكيد دخول المشرف الأول (رمز التهيئة)
      </summary>
      <div className="space-y-3 pt-2">
        <Field label="رمز التهيئة الإداري">
          {(control) => (
            <Input {...control} type="password" dir="ltr" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
          )}
        </Field>
        <Button disabled={confirm.isPending || !token.trim()} onClick={() => confirm.mutate()} fullWidthOnMobile>
          {confirm.isPending ? 'جاري التأكيد...' : 'تأكيد رمز التهيئة'}
        </Button>
        {confirm.isSuccess && <NoticeBanner>تم تأكيد طلب المشرف. سيتم الدخول تلقائياً.</NoticeBanner>}
        <ErrorBanner message={confirm.error?.message} />
      </div>
    </details>
  );
}
