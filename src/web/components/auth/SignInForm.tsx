import { ShieldCheck } from 'lucide-react';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { useSignIn, type OtpStep, type SignInState } from '@web/components/auth/use-sign-in';
import { WhatsappStep } from '@web/components/auth/WhatsappStep';
import { Button, Card, Field, Input } from '@web/components/ui';
import { normalizeDigits } from '@web/lib/formatters';

const MIN_PHONE_DIGITS = 9;

const isPhoneComplete = (phone: string) => normalizeDigits(phone).replace(/\D/g, '').length >= MIN_PHONE_DIGITS;

type StateProps = { s: SignInState };

function PhoneStep({ s }: StateProps) {
  const phoneComplete = isPhoneComplete(s.phone);
  return (
    <>
      <Field
        label="رقم الهاتف"
        hint={
          phoneComplete ? undefined : (
            <>اكتب الرقم كاملاً مع رمز الدولة، أو ابدأ بـ <bdi dir="ltr">059</bdi> / <bdi dir="ltr">056</bdi></>
          )
        }
      >
        {(control) => (
          <Input
            {...control}
            ref={s.phoneInput}
            type="tel"
            dir="ltr"
            inputMode="numeric"
            autoComplete="tel"
            placeholder="+970 599 123 456"
            value={s.phone}
            onChange={(e) => s.setPhone(e.target.value)}
          />
        )}
      </Field>
      <ErrorBanner message={s.request.error?.message} />
      <Button
        variant={s.otp ? 'secondary' : 'primary'}
        disabled={s.request.isPending || !phoneComplete}
        onClick={() => s.request.mutate()}
        fullWidthOnMobile
      >
        {s.request.isPending ? 'جاري الإرسال...' : 'إرسال رمز التحقق'}
      </Button>
    </>
  );
}

/** In local development the server returns the code itself, so no SMS or WhatsApp is needed. */
function DevCodeNote({ devCode }: { devCode: string }) {
  return (
    <div className="rounded-tile bg-info-soft p-3 text-caption text-info">
      <p className="m-0 flex items-center gap-1.5 font-semibold">
        <ShieldCheck className="size-4" aria-hidden="true" />
        رمز التطوير المحلي
      </p>
      <bdi dir="ltr" className="mt-1 block text-heading font-semibold tracking-widest">{devCode}</bdi>
    </div>
  );
}

function CodeField({ s }: StateProps) {
  return (
    <Field label="رمز التحقق (6 أرقام)">
      {(control) => (
        <Input
          {...control}
          ref={s.codeInput}
          dir="ltr"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          value={s.code}
          onChange={(e) => s.setCode(e.target.value)}
        />
      )}
    </Field>
  );
}

function ProfileFields({ s }: StateProps) {
  const { profile } = s;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="اسم المستخدم">
          {(control) => (
            <Input
              {...control}
              placeholder="مثال: أم محمد"
              value={profile.aliasName}
              onChange={(e) => {
                s.resumeAutoCheck();
                profile.setAliasName(e.target.value);
              }}
            />
          )}
        </Field>
        <Field label="القرية / البلدة / المدينة">
          {(control) => (
            <Input
              {...control}
              placeholder="جنين، قباطية، يعبد..."
              value={profile.area}
              onChange={(e) => {
                s.resumeAutoCheck();
                profile.setArea(e.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <label className="flex min-h-11 items-center gap-2.5 text-subhead text-ink">
        <input type="checkbox" className="size-5 shrink-0 accent-ink" checked={profile.isAdultConfirmed} onChange={(e) => profile.setIsAdultConfirmed(e.target.checked)} />
        أؤكد أن عمري 18 عاماً فأكثر
      </label>
    </>
  );
}

function VerifyActions({ s }: StateProps) {
  const { verify } = s;
  return (
    <>
      {s.waitingNotice && <NoticeBanner>{s.waitingNotice}</NoticeBanner>}
      <ErrorBanner message={s.visibleVerifyError} />
      <Button
        disabled={verify.isPending || !s.canVerify}
        onClick={() => {
          s.resumeAutoCheck();
          verify.mutate({ auto: false });
        }}
        fullWidthOnMobile
      >
        {verify.isPending ? 'جاري التحقق...' : s.waitsForStaff ? 'تحقق من التأكيد' : 'تأكيد الرمز والدخول'}
      </Button>
      <Button variant="ghost" onClick={s.changeNumber} fullWidthOnMobile>
        تغيير الرقم
      </Button>
    </>
  );
}

/** Everything after "send code": the code or WhatsApp step, the profile fields and the confirm buttons. */
function CodeStep({ s, otp }: StateProps & { otp: OtpStep }) {
  return (
    <div className="space-y-4 border-t border-line pt-4">
      {otp.devCode && <DevCodeNote devCode={otp.devCode} />}
      {s.waitsForStaff ? <WhatsappStep otp={otp} bootstrapReference={otp.reference} /> : <CodeField s={s} />}
      <ProfileFields s={s} />
      <VerifyActions s={s} />
    </div>
  );
}

/** Sign-in with a phone number, confirmed by a one-time code or by staff over WhatsApp. */
export function SignInForm() {
  const s = useSignIn();
  return (
    <div className="mx-auto max-w-lg">
      <Card className="space-y-4">
        <h1 className="m-0 text-title font-bold text-ink">الدخول وتوثيق رقم الهاتف</h1>
        <PhoneStep s={s} />
        {s.otp && <CodeStep s={s} otp={s.otp} />}
      </Card>
    </div>
  );
}
