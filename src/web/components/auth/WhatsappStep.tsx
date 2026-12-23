import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import type { OtpStep } from '@web/components/auth/use-sign-in';
import { Button, Field, Input, buttonClass } from '@web/components/ui';
import { bootstrapConfirmOtp } from '@web/lib/api';

/** Lets the very first admin confirm their own sign-in with the setup token. */
function BootstrapPanel({ reference }: { reference: string }) {
  const [token, setToken] = useState('');
  const confirm = useMutation({
    mutationFn: () => bootstrapConfirmOtp({ reference, token }),
    onSuccess: () => setToken(''),
  });
  return (
    <details className="rounded-tile bg-sunken p-3">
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
        {confirm.isSuccess && <NoticeBanner>تم تأكيد طلب المشرف. اضغط زر الدخول بالأسفل.</NoticeBanner>}
        <ErrorBanner message={confirm.error?.message} />
      </div>
    </details>
  );
}

/** The WhatsApp step: send the reference to the shop, then wait for staff to confirm it. */
export function WhatsappStep({ otp, bootstrapReference }: { otp: OtpStep; bootstrapReference: string | undefined }) {
  const staff = otp.staffWhatsapp;
  return (
    <div className="space-y-3">
      <p className="m-0 text-body text-ink">أرسل رسالة التفعيل عبر واتساب وسيتم تسجيل دخولك تلقائياً فور وصولها.</p>
      <bdi dir="ltr" className="block rounded-tile bg-sunken p-3 text-subhead leading-7 break-all text-ink">{otp.reference}</bdi>
      <div className="grid gap-2 sm:flex">
        <a
          className={buttonClass({ variant: 'primary', fullWidthOnMobile: true })}
          target="_blank"
          rel="noreferrer"
          href={`https://wa.me/${staff}?text=${encodeURIComponent(otp.reference ?? '')}`}
        >
          إرسال المرجع عبر واتساب
        </a>
        <a className={buttonClass({ variant: 'secondary', fullWidthOnMobile: true })} href={`tel:+${staff}`}>
          الاتصال برقم المحل (بدون واتساب)
        </a>
      </div>
      <p role="status" className="m-0 flex items-center gap-2 text-caption text-ink-muted">
        <LoaderCircle className="size-4 shrink-0 text-brand motion-safe:animate-spin" aria-hidden="true" />
        <span>بانتظار رسالة واتساب… يتم التحقق والدخول تلقائياً.</span>
      </p>
      {otp.bootstrapAvailable && bootstrapReference && <BootstrapPanel reference={bootstrapReference} />}
    </div>
  );
}
