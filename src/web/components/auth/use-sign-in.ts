import { useEffect, useRef, useState, type RefObject } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEnterAccount } from '@web/components/auth/use-enter-account';
import { useStaffConfirmationPoll } from '@web/components/auth/use-staff-confirmation-poll';
import { requestOtp, verifyOtp } from '@web/lib/api';
import {
  ApiError,
  clearPendingPhoneState,
  readPendingPhoneState,
  savePendingPhoneState,
  type PendingPhoneState,
} from '@web/lib/http';
import { normalizeDigits } from '@web/lib/formatters';
import { queryKeys } from '@web/lib/query-keys';

const WAITING_FOR_STAFF = 'بانتظار تأكيد الموظف';
export const OTP_EXPIRED_MESSAGE = 'انتهت مهلة تأكيد الرقم (30 دقيقة). ابدأ من جديد أو تواصل مع الإدارة.';

/** What the server sent after "continue": a request for an admin's password, a WhatsApp reference, or (in local development) the code itself. */
export type OtpStep = {
  reference?: string;
  staffWhatsapp?: string;
  passwordRequired?: boolean;
  whatsappAutoVerify?: boolean;
  adminApprovalRequired?: boolean;
  expiresAt?: string;
  devCode?: string;
};

type TerminalState = {
  kind: 'expired' | 'invalid';
  message: string;
};

function restoredOtpStep(restored: PendingPhoneState | null): OtpStep | null {
  if (!restored) return null;
  return {
    reference: restored.reference,
    staffWhatsapp: restored.staffWhatsapp,
    whatsappAutoVerify: restored.whatsappAutoVerify,
    adminApprovalRequired: restored.adminApprovalRequired,
    expiresAt: restored.expiresAt,
  };
}

export function useOtpExpiryTimer(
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
    const onReturn = () => {
      if (Date.now() >= expiresMs) onExpireRef.current();
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [waitsForStaff, stopped, expiresAt]);
}

interface VerifyInput {
  phone: string;
  waitsForStaff: boolean;
  setAutoPollStopped: (stopped: boolean) => void;
  codeInput: RefObject<HTMLInputElement | null>;
  attemptIdRef: RefObject<number>;
  confirmedGoogleIdRef: RefObject<string | undefined>;
  setTerminalState: (state: TerminalState) => void;
}

/**
 * Signs in with the code, or checks whether staff confirmed the number. "Still waiting for
 * staff" is not an error, so it stays silent; any other failure stops the automatic checks.
 */
function useVerifyMutation({
  phone,
  waitsForStaff,
  setAutoPollStopped,
  codeInput,
  attemptIdRef,
  confirmedGoogleIdRef,
  setTerminalState,
}: VerifyInput) {
  const qc = useQueryClient();
  const enterAccount = useEnterAccount();
  return useMutation({
    mutationFn: (vars: { code?: string; auto?: boolean; attemptId?: number }) =>
      verifyOtp({
        phone,
        code: vars.code ?? '',
        ...(confirmedGoogleIdRef.current
          ? { linkPendingGoogle: true, linkPendingGoogleConfirmation: confirmedGoogleIdRef.current }
          : {}),
      }),
    onError: (err, vars) => {
      if (vars.attemptId !== undefined && vars.attemptId !== attemptIdRef.current) return;
      if (waitsForStaff && err.message.includes(WAITING_FOR_STAFF)) return;
      if (waitsForStaff && err instanceof ApiError && [400, 403, 410].includes(err.status)) {
        clearPendingPhoneState();
        const kind = err.status === 410 || err.message.includes('انتهت') ? 'expired' : 'invalid';
        setTerminalState({ kind, message: err.message });
      }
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
      enterAccount(res);
    },
  });
}

/** Asks the server to start sign-in for the phone number and remembers the step across reloads. */
function useRequestMutation(phone: string, phoneInput: RefObject<HTMLInputElement | null>, startStep: (step: OtpStep) => void) {
  return useMutation({
    mutationFn: () => requestOtp(phone),
    onError: () => phoneInput.current?.focus(),
    onSuccess: (res) => {
      // Nothing to wait for, so a reload simply starts again from the number.
      if (res.passwordRequired) return startStep({ passwordRequired: true });
      startStep({
        reference: res.reference,
        staffWhatsapp: res.staffWhatsapp,
        whatsappAutoVerify: res.whatsappAutoVerify,
        adminApprovalRequired: res.adminApprovalRequired,
        expiresAt: res.expiresAt,
        devCode: res.devCode,
      });
      savePendingPhoneState({
        phone,
        expiresAt: res.expiresAt,
        reference: res.reference,
        staffWhatsapp: res.staffWhatsapp,
        maskedDestination: res.maskedDestination,
        whatsappAutoVerify: res.whatsappAutoVerify,
        adminApprovalRequired: res.adminApprovalRequired,
      });
    },
  });
}

/** All state of sign-in: the phone number, the confirm step and the automatic staff check. */
export function useSignIn({ pendingConfirmationId }: { pendingConfirmationId?: string } = {}) {
  const phoneInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const attemptIdRef = useRef(0);
  const [attemptId, setAttemptId] = useState(0);
  const [consentedKey, setConsentedKey] = useState<string | null>(null);
  const [restored] = useState(() => readPendingPhoneState());
  const [phone, setPhone] = useState(restored?.phone ?? '');
  const currentConsentKey = pendingConfirmationId ? `${pendingConfirmationId}:${phone}:${attemptId}` : null;
  if (consentedKey !== null && consentedKey !== currentConsentKey) {
    setConsentedKey(null);
  }
  const confirmGoogleLink = Boolean(currentConsentKey && consentedKey === currentConsentKey);
  const confirmedGoogleId = confirmGoogleLink ? pendingConfirmationId : undefined;
  const confirmedGoogleIdRef = useRef(confirmedGoogleId);
  confirmedGoogleIdRef.current = confirmedGoogleId;
  const [otp, setOtp] = useState<OtpStep | null>(() => restoredOtpStep(restored));
  const [autoPollStopped, setAutoPollStopped] = useState(false);
  const [terminalState, setTerminalState] = useState<TerminalState | null>(null);
  const [code, setCode] = useState('');
  const waitsForStaff = Boolean(otp?.reference);
  const verify = useVerifyMutation({
    phone,
    waitsForStaff,
    setAutoPollStopped,
    codeInput,
    attemptIdRef,
    confirmedGoogleIdRef,
    setTerminalState,
  });

  /** Starts a fresh confirm step (or none) and forgets the previous attempt. */
  const resetStep = (step: OtpStep | null) => {
    attemptIdRef.current += 1;
    setAttemptId(attemptIdRef.current);
    setConsentedKey(null);
    confirmedGoogleIdRef.current = undefined;
    setCode('');
    setAutoPollStopped(false);
    setTerminalState(null);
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
  useOtpExpiryTimer(waitsForStaff, Boolean(terminalState), otp?.expiresAt, () => {
    clearPendingPhoneState();
    setAutoPollStopped(true);
    setTerminalState({ kind: 'expired', message: OTP_EXPIRED_MESSAGE });
  });
  useEffect(() => {
    if (otp && !otp.reference) codeInput.current?.focus();
  }, [otp]);

  const isWaitingConflict = waitsForStaff && Boolean(verify.error?.message.includes(WAITING_FOR_STAFF));
  return {
    phoneInput, codeInput, phone, setPhone, otp, code, setCode, waitsForStaff, autoPollStopped,
    attemptId,
    confirmGoogleLink,
    setConfirmGoogleLink: (checked: boolean) => {
      setConsentedKey(checked ? currentConsentKey : null);
      confirmedGoogleIdRef.current = checked && currentConsentKey ? pendingConfirmationId : undefined;
    },
    isExpired: terminalState?.kind === 'expired',
    terminalKind: terminalState?.kind ?? null,
    verify, request,
    visibleVerifyError: terminalState?.message ?? (isWaitingConflict ? undefined : verify.error?.message),
    /** Sends only the digits, so a pasted "123 456" or "١٢٣-٤٥٦" works. */
    submitCode: (value: string) =>
      verify.mutate({ code: normalizeDigits(value).replace(/\D/g, ''), attemptId: attemptIdRef.current }),
    /** After a failure, checks once more and restarts the automatic checks. */
    retryCheck: () => {
      setTerminalState(null);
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
