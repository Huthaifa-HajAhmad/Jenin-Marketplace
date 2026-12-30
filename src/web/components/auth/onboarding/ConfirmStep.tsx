import { ShieldCheck } from 'lucide-react';
import { isSamePalestinePhone } from '@shared/arabic/normalize';
import { phoneRequestCode } from '@shared/phone-request-code';
import { ErrorBanner } from '@web/components/admin/Banners';
import { CODE_LENGTH, CodeInput } from '@web/components/auth/onboarding/CodeInput';
import { WhatsappGlyph } from '@web/components/auth/onboarding/hero-glyphs';
import { BIG_BUTTON, StepActions, StepHeading } from '@web/components/auth/onboarding/OnboardingFrame';
import { PendingGoogleConfirmCard } from '@web/components/auth/onboarding/PendingGoogleConfirmCard';
import type { OtpStep, SignInState } from '@web/components/auth/use-sign-in';
import { Button, buttonClass } from '@web/components/ui';
import { cn } from '@web/lib/cn';
import type { PendingGoogleState } from '@web/lib/http';

type StepProps = {
  s: SignInState;
  otp: OtpStep;
  pendingGoogle?: PendingGoogleState | null;
  confirmGoogleLink?: boolean;
  onConfirmGoogleLinkChange?: (checked: boolean) => void;
  onCancelPendingGoogle?: () => void;
};

/** The number we are confirming, with a quiet way back to fix it. */
export function SentTo({ s }: { s: SignInState }) {
  return (
    <>
      <bdi dir="ltr" className="tabular-nums">{s.phone}</bdi>
      {' · '}
      <button type="button" onClick={s.changeNumber} className="min-h-11 font-semibold text-ink underline underline-offset-4">
        تغيير
      </button>
    </>
  );
}

/** A calm "live" dot. Nothing else on the screen changes while the automatic check runs. */
function WaitingLine({ text = 'بانتظار رسالتك' }: { text?: string }) {
  return (
    <p role="status" className="flex items-center gap-2.5 text-subhead font-semibold text-ink">
      <span className="relative flex size-2.5" aria-hidden="true">
        <span className="absolute inline-flex size-full rounded-full bg-brand opacity-50 motion-safe:animate-ping" />
        <span className="relative inline-flex size-2.5 rounded-full bg-brand" />
      </span>
      {text}
    </p>
  );
}

function WaitingNote({ autoVerify }: { autoVerify?: boolean }) {
  return (
    <p className="mt-1.5 text-caption text-ink-muted">
      {autoVerify
        ? 'أرسل الرسالة الجاهزة في واتساب ثم ارجع هنا للدخول تلقائياً.'
        : 'أرسل الرسالة في واتساب ثم ارجع هنا؛ يتم الدخول تلقائياً فور تأكيد الإدارة.'}
    </p>
  );
}

/**
 * The ready-made WhatsApp message. Its last line opens this request on the staff page. The phone
 * number is left out on purpose: staff must read the real sender from WhatsApp, not from the text.
 */
function staffMessage(reference: string): string {
  return `مرحباً، أريد الدخول إلى سوق جنين.\nالرمز: ${phoneRequestCode(reference)}\nرابط الطلب للإدارة:\n${window.location.origin}/admin?request=${reference}`;
}

/** Step 2 with WhatsApp: open the ready-made message; staff confirm it and we sign in by ourselves. */
export function WhatsappConfirm({
  s,
  otp,
  pendingGoogle = null,
  confirmGoogleLink = false,
  onConfirmGoogleLinkChange,
  onCancelPendingGoogle,
}: StepProps) {
  if (s.terminalKind) return (
    <div className="flex flex-1 flex-col">
      <StepHeading
        key={s.terminalKind}
        title={s.terminalKind === 'expired' ? 'انتهى طلب الدخول' : 'تعذّر إكمال الطلب'}
      >
        {s.visibleVerifyError}
      </StepHeading>
      <StepActions>
        <Button className={BIG_BUTTON} onClick={s.changeNumber}>ابدأ من جديد</Button>
      </StepActions>
    </div>
  );
  const staff = otp.staffWhatsapp;
  const reference = otp.reference ?? '';
  if (otp.adminApprovalRequired) {
    const isSelfStaffPhone = Boolean(staff && isSamePalestinePhone(s.phone, `+${staff}`));
    return (
      <div className="flex flex-1 flex-col">
        <StepHeading title="بانتظار تأكيد مدير">
          <SentTo s={s} />
        </StepHeading>
        {pendingGoogle?.confirmationId && onConfirmGoogleLinkChange && (
          <PendingGoogleConfirmCard
            pendingGoogle={pendingGoogle}
            checked={confirmGoogleLink}
            onChange={onConfirmGoogleLinkChange}
            onCancel={onCancelPendingGoogle}
            checkboxLabel="ربط حساب Google هذا بحساب الإدارة"
          />
        )}
        {s.autoPollStopped ? (
          <div className="mt-4 space-y-3">
            <ErrorBanner message={s.visibleVerifyError} />
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={s.retryCheck} disabled={s.verify.isPending}>إعادة المحاولة</Button>
              <Button variant="ghost" onClick={s.changeNumber}>ابدأ من جديد</Button>
            </div>
          </div>
        ) : (
          <div className="mt-6 space-y-3 rounded-tile bg-sunken p-4">
            <WaitingLine text="بانتظار تأكيد المدير" />
            <p className="text-caption text-ink-muted">
              الرمز للتأكيد:{' '}
              <bdi dir="ltr" className="text-heading font-bold tracking-widest text-ink tabular-nums">
                {phoneRequestCode(reference)}
              </bdi>
            </p>
            <p className="text-caption text-ink-muted">
              حساب المدير بدون كلمة سر يتطلب تأكيد مدير آخر من لوحة الإدارة. إذا كنت المدير الأساسي لأول مرة، اضبط كلمة السر من إعدادات الخادم.
            </p>
          </div>
        )}
        {staff && !isSelfStaffPhone && (
          <StepActions>
            <a
              className={buttonClass({ variant: 'secondary', className: BIG_BUTTON })}
              target="_blank"
              rel="noreferrer"
              href={`https://wa.me/${staff}?text=${encodeURIComponent(staffMessage(reference))}`}
            >
              <WhatsappGlyph className="size-5" />
              إرسال رابط الطلب للمدير عبر واتساب
            </a>
          </StepActions>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col">
      <StepHeading title="أكّد رقمك عبر واتساب">
        <SentTo s={s} />
      </StepHeading>
      {pendingGoogle?.confirmationId && onConfirmGoogleLinkChange && (
        <PendingGoogleConfirmCard
          pendingGoogle={pendingGoogle}
          checked={confirmGoogleLink}
          onChange={onConfirmGoogleLinkChange}
          onCancel={onCancelPendingGoogle}
        />
      )}
      {s.autoPollStopped ? (
        <div className="mt-4 space-y-3">
          <ErrorBanner message={s.visibleVerifyError} />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={s.retryCheck} disabled={s.verify.isPending}>إعادة المحاولة</Button>
            <Button variant="ghost" onClick={s.changeNumber}>ابدأ من جديد</Button>
          </div>
        </div>
      ) : (
        <div className="mt-6 rounded-tile bg-sunken p-4">
          <WaitingLine />
          <WaitingNote autoVerify={otp.whatsappAutoVerify} />
        </div>
      )}
      <StepActions>
        <a
          className={buttonClass({ className: cn(BIG_BUTTON, 'bg-brand hover:bg-brand-hover') })}
          target="_blank"
          rel="noreferrer"
          href={`https://wa.me/${staff}?text=${encodeURIComponent(staffMessage(reference))}`}
        >
          <WhatsappGlyph className="size-5" />
          افتح واتساب
        </a>
        <p className="text-center text-subhead text-ink-muted">
          لا يوجد واتساب؟{' '}
          <a href={`tel:+${staff}`} className="font-semibold text-ink underline underline-offset-4">اتصل بالمحل</a>
          {' '}واقرأ لهم الرمز <bdi dir="ltr" className="font-semibold text-ink tabular-nums">{phoneRequestCode(reference)}</bdi>
        </p>
      </StepActions>
    </div>
  );
}

/** In local development the server returns the code itself, so no SMS or WhatsApp is needed. */
function DevCodeNote({ devCode }: { devCode: string }) {
  return (
    <div className="mt-4 rounded-tile bg-info-soft p-3 text-caption text-info">
      <p className="flex items-center gap-1.5 font-semibold">
        <ShieldCheck className="size-4" aria-hidden="true" />
        رمز التطوير المحلي
      </p>
      <bdi dir="ltr" className="mt-1 block text-heading font-semibold tracking-widest">{devCode}</bdi>
    </div>
  );
}

/** Step 2 with a one-time code. It signs in by itself once all six digits are typed. */
export function CodeConfirm({
  s,
  otp,
  pendingGoogle = null,
  confirmGoogleLink = false,
  onConfirmGoogleLinkChange,
  onCancelPendingGoogle,
}: StepProps) {
  const ready = s.code.length === CODE_LENGTH;
  return (
    <form
      className="flex flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !s.verify.isPending) s.submitCode(s.code);
      }}
    >
      <StepHeading title="أدخل الرمز">
        <SentTo s={s} />
      </StepHeading>
      {pendingGoogle?.confirmationId && onConfirmGoogleLinkChange && (
        <PendingGoogleConfirmCard
          pendingGoogle={pendingGoogle}
          checked={confirmGoogleLink}
          onChange={onConfirmGoogleLinkChange}
          onCancel={onCancelPendingGoogle}
        />
      )}
      {otp.devCode && <DevCodeNote devCode={otp.devCode} />}
      <label htmlFor="otp-code" className="sr-only">رمز التحقق</label>
      <CodeInput
        id="otp-code"
        inputRef={s.codeInput}
        value={s.code}
        // An unfinished code is a new try, so the red marks of the last one go away.
        isInvalid={ready && Boolean(s.visibleVerifyError)}
        onChange={(value) => {
          // A seventh digit changes nothing, so a wrong code is not sent again.
          if (value === s.code) return;
          s.setCode(value);
          if (value.length === CODE_LENGTH && !s.verify.isPending) s.submitCode(value);
        }}
      />
      <ErrorBanner className="mt-4" message={s.visibleVerifyError} />
      <StepActions>
        <Button type="submit" disabled={!ready || s.verify.isPending} className={BIG_BUTTON}>
          {s.verify.isPending ? 'جارٍ الدخول…' : 'دخول'}
        </Button>
      </StepActions>
    </form>
  );
}
