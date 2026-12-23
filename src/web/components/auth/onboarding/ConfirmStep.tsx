import { ShieldCheck } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { BootstrapPanel } from '@web/components/auth/onboarding/BootstrapPanel';
import { WhatsappGlyph } from '@web/components/auth/onboarding/hero-glyphs';
import { BIG_BUTTON, StepActions, StepHeading } from '@web/components/auth/onboarding/OnboardingFrame';
import type { OtpStep, SignInState } from '@web/components/auth/use-sign-in';
import { Button, CONTROL_CLASS, buttonClass } from '@web/components/ui';
import { cn } from '@web/lib/cn';
import { normalizeDigits } from '@web/lib/formatters';

type StepProps = { s: SignInState; otp: OtpStep };

/** The number we are confirming, with a quiet way back to fix it. */
function SentTo({ s }: { s: SignInState }) {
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
function WaitingLine() {
  return (
    <p role="status" className="m-0 mt-4 flex items-center gap-2.5 text-subhead text-ink-muted">
      <span className="relative flex size-2.5" aria-hidden="true">
        <span className="absolute inline-flex size-full rounded-full bg-brand opacity-50 motion-safe:animate-ping" />
        <span className="relative inline-flex size-2.5 rounded-full bg-brand" />
      </span>
      بانتظار رسالتك
    </p>
  );
}

function hasSetupHash(hash: string): boolean {
  return new URLSearchParams(hash.replace(/^#/, '')).has('setup');
}

function WaitingNote({ autoVerify }: { autoVerify?: boolean }) {
  return (
    <p className="m-0 mt-1.5 text-caption text-ink-muted">
      {autoVerify
        ? 'أرسل الرسالة الجاهزة في واتساب ثم ارجع هنا للدخول تلقائياً.'
        : 'أرسل الرسالة في واتساب ثم ارجع هنا؛ يتم الدخول تلقائياً فور تأكيد الإدارة.'}
    </p>
  );
}

function AdminSetupLink({ available, hash }: { available?: boolean; hash: string }) {
  if (!available || hasSetupHash(hash)) return null;
  return (
    <>
      {' · '}
      <Link to="/auth#setup" className="font-semibold text-ink underline underline-offset-4">
        دخول المشرف
      </Link>
    </>
  );
}

/** Step 2 with WhatsApp: open the ready-made message; staff confirm it and we sign in by ourselves. */
export function WhatsappConfirm({ s, otp }: StepProps) {
  const { hash } = useLocation();
  const staff = otp.staffWhatsapp;
  return (
    <div className="flex flex-1 flex-col">
      <StepHeading title="أكّد رقمك عبر واتساب">
        <SentTo s={s} />
      </StepHeading>
      {s.autoPollStopped ? (
        <div className="mt-4 space-y-3">
          <ErrorBanner message={s.visibleVerifyError} />
          <div className="flex flex-wrap gap-2">
            {!s.isExpired && (
              <Button variant="secondary" onClick={s.retryCheck} disabled={s.verify.isPending}>إعادة المحاولة</Button>
            )}
            <Button variant="ghost" onClick={s.changeNumber}>ابدأ من جديد</Button>
          </div>
        </div>
      ) : (
        <>
          <WaitingLine />
          <WaitingNote autoVerify={otp.whatsappAutoVerify} />
        </>
      )}
      {hasSetupHash(hash) && otp.bootstrapAvailable && otp.reference && <BootstrapPanel reference={otp.reference} />}
      <StepActions>
        <a
          className={buttonClass({ className: cn(BIG_BUTTON, 'bg-brand hover:bg-brand-hover') })}
          target="_blank"
          rel="noreferrer"
          href={`https://wa.me/${staff}?text=${encodeURIComponent(otp.reference ?? '')}`}
        >
          <WhatsappGlyph className="size-5" />
          افتح واتساب
        </a>
        <p className="m-0 text-center text-subhead text-ink-muted">
          لا يوجد واتساب؟{' '}
          <a href={`tel:+${staff}`} className="font-semibold text-ink underline underline-offset-4">اتصل بالمحل</a>
          <AdminSetupLink available={otp.bootstrapAvailable} hash={hash} />
        </p>
      </StepActions>
    </div>
  );
}

/** In local development the server returns the code itself, so no SMS or WhatsApp is needed. */
function DevCodeNote({ devCode }: { devCode: string }) {
  return (
    <div className="mt-4 rounded-tile bg-info-soft p-3 text-caption text-info">
      <p className="m-0 flex items-center gap-1.5 font-semibold">
        <ShieldCheck className="size-4" aria-hidden="true" />
        رمز التطوير المحلي
      </p>
      <bdi dir="ltr" className="mt-1 block text-heading font-semibold tracking-widest">{devCode}</bdi>
    </div>
  );
}

const CODE_LENGTH = 6;

/** Step 2 with a one-time code. It signs in by itself once all six digits are typed. */
export function CodeConfirm({ s, otp }: StepProps) {
  const ready = normalizeDigits(s.code).replace(/\D/g, '').length === CODE_LENGTH;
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
      {otp.devCode && <DevCodeNote devCode={otp.devCode} />}
      <label htmlFor="otp-code" className="sr-only">رمز التحقق</label>
      <input
        id="otp-code"
        ref={s.codeInput}
        dir="ltr"
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="••••••"
        value={s.code}
        onChange={(e) => {
          const value = e.target.value;
          s.setCode(value);
          if (normalizeDigits(value).replace(/\D/g, '').length === CODE_LENGTH && !s.verify.isPending) s.submitCode(value);
        }}
        className={cn(CONTROL_CLASS, 'mt-6 h-16 rounded-tile text-center text-[1.75rem] tracking-[0.5em] tabular-nums')}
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
