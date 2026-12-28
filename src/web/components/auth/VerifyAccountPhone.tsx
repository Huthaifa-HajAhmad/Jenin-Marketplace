import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { parsePalestinePhone } from '@shared/arabic/normalize';
import { phoneRequestCode } from '@shared/phone-request-code';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { CODE_LENGTH, CodeInput } from '@web/components/auth/onboarding/CodeInput';
import { WhatsappGlyph } from '@web/components/auth/onboarding/hero-glyphs';
import { useStaffConfirmationPoll } from '@web/components/auth/use-staff-confirmation-poll';
import { OTP_EXPIRED_MESSAGE, useOtpExpiryTimer } from '@web/components/auth/use-sign-in';
import { Button, CONTROL_CLASS, buttonClass } from '@web/components/ui';
import { requestOtp, verifyOtp, type fetchMe } from '@web/lib/api';
import { normalizeDigits } from '@web/lib/formatters';
import { ApiError } from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';

const WAITING_FOR_STAFF = 'بانتظار تأكيد الموظف';

interface ActiveRequest {
  phone: string;
  reference?: string;
  staffWhatsapp?: string;
  expiresAt?: string;
  devCode?: string;
}

function buildVerifyMessage(reference: string): string {
  return `مرحباً، أريد توثيق رقم هاتفي في سوق جنين.\nالرمز: ${phoneRequestCode(reference)}\nرابط الطلب للإدارة:\n${window.location.origin}/admin?request=${reference}`;
}

/** Lets a signed-in Google-only member verify or correct their phone number without signing out. */
export function VerifyAccountPhone({ onVerified }: { onVerified?: () => void }) {
  const qc = useQueryClient();
  const phoneId = useId();
  const codeId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const waitingRef = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [active, setActive] = useState<ActiveRequest | null>(null);
  const [pollStopped, setPollStopped] = useState(false);
  const [terminalError, setTerminalError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);

  const phoneValid = parsePalestinePhone(phone) !== null;
  const waitsForStaff = Boolean(active?.reference);

  const request = useMutation({
    mutationFn: () => requestOtp(phone.trim()),
    onSuccess: (res) => {
      setCode('');
      setPollStopped(false);
      setTerminalError(null);
      setActive({
        phone: phone.trim(),
        reference: res.reference,
        staffWhatsapp: res.staffWhatsapp,
        expiresAt: res.expiresAt,
        devCode: res.devCode,
      });
    },
  });

  const verify = useMutation({
    mutationFn: (value: string) => verifyOtp({ phone: active?.phone ?? phone.trim(), code: value }),
    onSuccess: (res) => {
      setVerified(true);
      setOpen(false);
      setActive(null);
      setTerminalError(null);
      qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (current) =>
        current ? { ...current, user: res.user } : res);
      void qc.invalidateQueries({ queryKey: queryKeys.me() });
      onVerified?.();
    },
    onError: (err) => {
      if (waitsForStaff && err.message.includes(WAITING_FOR_STAFF)) return;
      if (waitsForStaff) {
        setPollStopped(true);
        if (err instanceof ApiError && [400, 403, 410].includes(err.status)) {
          setTerminalError(err.message);
        }
      }
    },
  });

  useStaffConfirmationPoll({
    waitsForStaff,
    stopped: pollStopped || Boolean(terminalError) || verified,
    isChecking: verify.isPending,
    check: () => verify.mutate(''),
  });
  useOtpExpiryTimer(waitsForStaff, Boolean(terminalError) || verified, active?.expiresAt, () => {
    setPollStopped(true);
    setTerminalError(OTP_EXPIRED_MESSAGE);
  });

  useEffect(() => {
    if (open && !active) inputRef.current?.focus();
    if (active?.reference) waitingRef.current?.focus();
    else if (active) codeRef.current?.focus();
  }, [open, active]);

  if (verified) {
    return <NoticeBanner>تم توثيق رقم هاتفك بنجاح.</NoticeBanner>;
  }

  const isWaitingError = waitsForStaff && Boolean(verify.error?.message.includes(WAITING_FOR_STAFF));
  const visibleError = terminalError ?? request.error?.message ?? (isWaitingError ? undefined : verify.error?.message);
  const restart = () => { setActive(null); setTerminalError(null); setCode(''); verify.reset(); request.reset(); };

  if (!open) {
    return (
      <div id="verify-account-phone" className="space-y-2 rounded-tile bg-sunken p-4">
        <div className="flex items-center gap-2 text-subhead font-semibold text-ink">
          <ShieldCheck className="size-5 shrink-0 text-brand" aria-hidden="true" />
          <span>رقم الهاتف غير موثّق</span>
        </div>
        <p className="text-caption text-ink-muted">
          يمكنك توثيق رقمك أو تصحيحه هنا دون تسجيل الخروج.
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
          تأكيد رقم الهاتف
        </Button>
      </div>
    );
  }

  return (
    <div id="verify-account-phone" className="space-y-3 rounded-tile bg-sunken p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-subhead font-semibold text-ink">تأكيد رقم الهاتف</h3>
        <Button type="button" variant="ghost" size="sm" onClick={() => { setOpen(false); restart(); }}>
          إغلاق
        </Button>
      </div>
      {!active ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (phoneValid && !request.isPending) request.mutate();
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor={phoneId} className="block text-caption font-medium text-ink">
              رقم هاتفك الحالي أو الصحيح
            </label>
            <input
              id={phoneId}
              ref={inputRef}
              type="tel"
              dir="ltr"
              inputMode="tel"
              autoComplete="tel"
              placeholder="059 123 4567"
              value={phone}
              onChange={(e) => {
                if (request.error) request.reset();
                setPhone(e.target.value);
              }}
              className={`${CONTROL_CLASS} h-11 rounded-control tabular-nums`}
            />
          </div>
          <ErrorBanner message={visibleError} />
          <Button type="submit" disabled={!phoneValid || request.isPending} fullWidthOnMobile>
            {request.isPending ? 'جارٍ الإرسال…' : 'إرسال طلب التأكيد'}
          </Button>
        </form>
      ) : waitsForStaff ? (
        <div className="space-y-3">
          {terminalError ? (
            <>
              <ErrorBanner message={visibleError} />
              <Button type="button" variant="secondary" size="sm" onClick={restart}>طلب تأكيد جديد</Button>
            </>
          ) : (
            <>
              <p ref={waitingRef} role="status" tabIndex={-1} className="flex items-center gap-2 text-caption font-semibold text-ink outline-none">
                <CheckCircle2 className="size-4 text-brand" aria-hidden="true" />
                <span>بانتظار تأكيد الإدارة للرقم <bdi dir="ltr">{active.phone}</bdi></span>
              </p>
              <a
                href={`https://wa.me/${active.staffWhatsapp}?text=${encodeURIComponent(buildVerifyMessage(active.reference ?? ''))}`}
                target="_blank"
                rel="noreferrer"
                className={buttonClass({ className: 'w-full bg-brand hover:bg-brand-hover' })}
              >
                <WhatsappGlyph className="size-4" />
                افتح واتساب للتأكيد
              </a>
              <p className="text-caption text-ink-muted">
                الرمز: <bdi dir="ltr" className="font-semibold text-ink tabular-nums">{phoneRequestCode(active.reference ?? '')}</bdi>
              </p>
              <ErrorBanner message={visibleError} />
              {pollStopped && (
                <Button type="button" variant="secondary" size="sm" onClick={() => { setPollStopped(false); verify.mutate(''); }}>
                  إعادة الفحص
                </Button>
              )}
              <Button type="button" variant="ghost" size="sm" onClick={restart}>تغيير الرقم</Button>
            </>
          )}
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === CODE_LENGTH && !verify.isPending) verify.mutate(code);
          }}
        >
          {active.devCode && (
            <p className="rounded-control bg-info-soft p-2.5 text-caption text-info">
              رمز التطوير المحلي: <bdi dir="ltr" className="font-bold tracking-widest tabular-nums">{active.devCode}</bdi>
            </p>
          )}
          <label htmlFor={codeId} className="block text-caption font-medium text-ink">رمز التحقق</label>
          <CodeInput
            id={codeId}
            inputRef={codeRef}
            value={code}
            isInvalid={code.length === CODE_LENGTH && Boolean(visibleError)}
            onChange={(value) => {
              const cleaned = normalizeDigits(value).replace(/\D/g, '');
              setCode(cleaned);
              if (cleaned.length === CODE_LENGTH && !verify.isPending) verify.mutate(cleaned);
            }}
          />
          <ErrorBanner message={visibleError} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={code.length !== CODE_LENGTH || verify.isPending}>
              {verify.isPending ? 'جارٍ التأكيد…' : 'تأكيد الرقم'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => { setActive(null); setCode(''); verify.reset(); }}>
              تغيير الرقم
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
