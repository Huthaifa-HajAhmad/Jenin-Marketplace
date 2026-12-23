import { useEffect, useRef, useState, type RefObject } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useStaffConfirmationPoll } from '@web/components/auth/use-staff-confirmation-poll';
import { requestOtp, verifyOtp } from '@web/lib/api';
import {
  clearPendingPhoneState,
  readPendingPhoneState,
  savePendingPhoneState,
  type PendingPhoneState,
} from '@web/lib/http';
import { normalizeDigits } from '@web/lib/formatters';
import { queryKeys } from '@web/lib/query-keys';

const WAITING_FOR_STAFF = 'بانتظار تأكيد الموظف';
const OTP_EXPIRED_MESSAGE = 'انتهت مهلة تأكيد الرقم (10 دقائق). ابدأ من جديد أو تواصل مع الإدارة.';

/** What the server sent after "continue": a WhatsApp reference, or (in local development) the code itself. */
export type OtpStep = {
  reference?: string;
  staffWhatsapp?: string;
  bootstrapAvailable?: boolean;
  whatsappAutoVerify?: boolean;
  expiresAt?: string;
  devCode?: string;
};

function restoredOtpStep(restored: PendingPhoneState | null): OtpStep | null {
  if (!restored) return null;
  return {
    reference: restored.reference,
    staffWhatsapp: restored.staffWhatsapp,
    bootstrapAvailable: restored.bootstrapAvailable,
    whatsappAutoVerify: restored.whatsappAutoVerify,
    expiresAt: restored.expiresAt,
  };
}

function useOtpExpiryTimer(
  waitsForStaff: boolean,
  stopped: boolean,
  expiresAt: string | undefined,
  onExpire: () => void,
) {
  const onExpireRef = useRef(onExpire);
  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);
  useEffect(() => {
    if (!waitsForStaff || stopped || !expiresAt) return;
    const expiresMs = Date.parse(expiresAt);
    if (!Number.isFinite(expiresMs)) return;
    const timer = window.setTimeout(() => onExpireRef.current(), Math.max(0, expiresMs - Date.now()));
    return () => window.clearTimeout(timer);
  }, [waitsForStaff, stopped, expiresAt]);
}

interface VerifyInput {
  phone: string;
  waitsForStaff: boolean;
  setAutoPollStopped: (stopped: boolean) => void;
  codeInput: RefObject<HTMLInputElement | null>;
  attemptIdRef: RefObject<number>;
}

/**
 * Signs in with the code, or checks whether staff confirmed the number. "Still waiting for
 * staff" is not an error, so it stays silent; any other failure stops the automatic checks.
 */
function useVerifyMutation({ phone, waitsForStaff, setAutoPollStopped, codeInput, attemptIdRef }: VerifyInput) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { code?: string; auto?: boolean; attemptId?: number }) => verifyOtp({ phone, code: vars.code ?? '' }),
    onError: (err, vars) => {
      if (vars.attemptId !== undefined && vars.attemptId !== attemptIdRef.current) return;
      if (waitsForStaff && err.message.includes(WAITING_FOR_STAFF)) return;
      setAutoPollStopped(true);
      codeInput.current?.select();
    },
    onSuccess: (res, vars) => {
      if (vars.attemptId !== undefined && vars.attemptId !== attemptIdRef.current) {
        // Server already set the session cookie for this late verification; sync account state.
        clearPendingPhoneState();
        void qc.invalidateQueries({ queryKey: queryKeys.me() });
        return;
      }
      clearPendingPhoneState();
      qc.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
      qc.getMutationCache().clear();
      qc.setQueryData(queryKeys.me(), res);
    },
  });
}

/** Asks the server to start sign-in for the phone number and remembers the step across reloads. */
function useRequestMutation(phone: string, phoneInput: RefObject<HTMLInputElement | null>, startStep: (step: OtpStep) => void) {
  return useMutation({
    mutationFn: () => requestOtp(phone),
    onError: () => phoneInput.current?.focus(),
    onSuccess: (res) => {
      startStep({
        reference: res.reference,
        staffWhatsapp: res.staffWhatsapp,
        bootstrapAvailable: res.bootstrapAvailable,
        whatsappAutoVerify: res.whatsappAutoVerify,
        expiresAt: res.expiresAt,
        devCode: res.devCode,
      });
      savePendingPhoneState({
        phone,
        expiresAt: res.expiresAt,
        reference: res.reference,
        staffWhatsapp: res.staffWhatsapp,
        maskedDestination: res.maskedDestination,
        bootstrapAvailable: res.bootstrapAvailable,
        whatsappAutoVerify: res.whatsappAutoVerify,
      });
    },
  });
}

/** All state of sign-in: the phone number, the confirm step and the automatic staff check. */
export function useSignIn() {
  const phoneInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const attemptIdRef = useRef(0);
  const [restored] = useState(() => readPendingPhoneState());
  const [phone, setPhone] = useState(restored?.phone ?? '');
  const [otp, setOtp] = useState<OtpStep | null>(() => restoredOtpStep(restored));
  const [autoPollStopped, setAutoPollStopped] = useState(false);
  const [expiredMessage, setExpiredMessage] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const waitsForStaff = Boolean(otp?.reference);
  const verify = useVerifyMutation({ phone, waitsForStaff, setAutoPollStopped, codeInput, attemptIdRef });

  /** Starts a fresh confirm step (or none) and forgets the previous attempt. */
  const resetStep = (step: OtpStep | null) => {
    attemptIdRef.current += 1;
    setCode('');
    setAutoPollStopped(false);
    setExpiredMessage(null);
    verify.reset();
    setOtp(step);
  };
  const request = useRequestMutation(phone, phoneInput, resetStep);

  useStaffConfirmationPoll({
    waitsForStaff,
    stopped: autoPollStopped,
    isChecking: verify.isPending,
    check: (opts) => verify.mutate({ ...opts, attemptId: attemptIdRef.current }),
  });
  useOtpExpiryTimer(waitsForStaff, autoPollStopped, otp?.expiresAt, () => {
    clearPendingPhoneState();
    setAutoPollStopped(true);
    setExpiredMessage(OTP_EXPIRED_MESSAGE);
  });
  useEffect(() => {
    if (otp && !otp.reference) codeInput.current?.focus();
  }, [otp]);

  const isWaitingConflict = waitsForStaff && Boolean(verify.error?.message.includes(WAITING_FOR_STAFF));
  return {
    phoneInput, codeInput, phone, setPhone, otp, code, setCode, waitsForStaff, autoPollStopped,
    isExpired: Boolean(expiredMessage),
    verify, request,
    visibleVerifyError: expiredMessage ?? (isWaitingConflict ? undefined : verify.error?.message),
    /** Sends only the digits, so a pasted "123 456" or "١٢٣-٤٥٦" works. */
    submitCode: (value: string) =>
      verify.mutate({ code: normalizeDigits(value).replace(/\D/g, ''), attemptId: attemptIdRef.current }),
    /** After a failure, checks once more and restarts the automatic checks. */
    retryCheck: () => {
      setExpiredMessage(null);
      setAutoPollStopped(false);
      verify.mutate({ attemptId: attemptIdRef.current });
    },
    changeNumber: () => {
      clearPendingPhoneState();
      resetStep(null);
      window.setTimeout(() => phoneInput.current?.focus());
    },
  };
}

export type SignInState = ReturnType<typeof useSignIn>;
