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
import { queryKeys } from '@web/lib/query-keys';

const DEFAULT_AREA = 'جنين';
const WAITING_FOR_STAFF = 'بانتظار تأكيد الموظف';

/** What the server sent after "send code": a WhatsApp reference, or (in local development) the code itself. */
export type OtpStep = {
  reference?: string;
  staffWhatsapp?: string;
  bootstrapAvailable?: boolean;
  devCode?: string;
};

function restoredOtpStep(restored: PendingPhoneState | null): OtpStep | null {
  if (!restored) return null;
  return {
    reference: restored.reference,
    staffWhatsapp: restored.staffWhatsapp,
    bootstrapAvailable: restored.bootstrapAvailable,
  };
}

/** The profile fields filled in together with the code. */
function useProfileDraft() {
  const [aliasName, setAliasName] = useState('');
  const [area, setArea] = useState(DEFAULT_AREA);
  const [isAdultConfirmed, setIsAdultConfirmed] = useState(true);
  return { aliasName, setAliasName, area, setArea, isAdultConfirmed, setIsAdultConfirmed };
}

type ProfileDraft = ReturnType<typeof useProfileDraft>;

interface VerifyInput {
  phone: string;
  code: string;
  profile: ProfileDraft;
  waitsForStaff: boolean;
  setWaitingNotice: (notice: string | null) => void;
  setAutoPollStopped: (stopped: boolean) => void;
  codeInput: RefObject<HTMLInputElement | null>;
}

/**
 * Signs in with the code, or checks whether staff confirmed the number. "Still waiting for staff"
 * is not an error: it shows as a notice after a manual check and is silent during automatic checks.
 */
function useVerifyMutation({ phone, code, profile, waitsForStaff, setWaitingNotice, setAutoPollStopped, codeInput }: VerifyInput) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (_opts?: { auto?: boolean }) =>
      verifyOtp({
        phone,
        code,
        aliasName: profile.aliasName.trim() || undefined,
        area: profile.area.trim() || undefined,
        isAdultConfirmed: profile.isAdultConfirmed,
      }),
    onMutate: () => setWaitingNotice(null),
    onError: (err, vars) => {
      if (waitsForStaff && err.message.includes(WAITING_FOR_STAFF)) {
        if (!vars?.auto) setWaitingNotice(err.message);
        return;
      }
      setAutoPollStopped(true);
      codeInput.current?.select();
    },
    onSuccess: (res) => {
      setWaitingNotice(null);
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
      startStep({ reference: res.reference, staffWhatsapp: res.staffWhatsapp, bootstrapAvailable: res.bootstrapAvailable, devCode: res.devCode });
      savePendingPhoneState({
        phone,
        expiresAt: res.expiresAt,
        reference: res.reference,
        staffWhatsapp: res.staffWhatsapp,
        maskedDestination: res.maskedDestination,
        bootstrapAvailable: res.bootstrapAvailable,
      });
    },
  });
}

/** All state of the sign-in form: phone number, code step, profile fields and the automatic staff check. */
export function useSignIn() {
  const phoneInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [restored] = useState(() => readPendingPhoneState());
  const [phone, setPhone] = useState(restored?.phone ?? '');
  const [otp, setOtp] = useState<OtpStep | null>(() => restoredOtpStep(restored));
  const [waitingNotice, setWaitingNotice] = useState<string | null>(null);
  const [autoPollStopped, setAutoPollStopped] = useState(false);
  const [code, setCode] = useState('');
  const profile = useProfileDraft();
  const waitsForStaff = Boolean(otp?.reference);
  const verify = useVerifyMutation({ phone, code, profile, waitsForStaff, setWaitingNotice, setAutoPollStopped, codeInput });

  /** Starts a fresh code step (or none) and forgets the previous attempt. */
  const resetStep = (step: OtpStep | null) => {
    setCode('');
    setWaitingNotice(null);
    setAutoPollStopped(false);
    verify.reset();
    setOtp(step);
  };
  const request = useRequestMutation(phone, phoneInput, resetStep);

  useStaffConfirmationPoll({
    waitsForStaff,
    stopped: autoPollStopped,
    isChecking: verify.isPending,
    isAdultConfirmed: profile.isAdultConfirmed,
    check: verify.mutate,
  });
  useEffect(() => {
    if (otp && !otp.reference) codeInput.current?.focus();
  }, [otp]);

  const isWaitingConflict = waitsForStaff && Boolean(verify.error?.message.includes(WAITING_FOR_STAFF));
  return {
    phoneInput, codeInput, phone, setPhone, otp, code, setCode, profile, waitingNotice, waitsForStaff,
    verify, request,
    visibleVerifyError: isWaitingConflict ? undefined : verify.error?.message,
    canVerify: profile.isAdultConfirmed && (waitsForStaff || code.trim() !== ''),
    /** Any edit to the profile or a manual check restarts the automatic check after a failure. */
    resumeAutoCheck: () => setAutoPollStopped(false),
    changeNumber: () => {
      clearPendingPhoneState();
      resetStep(null);
    },
  };
}

export type SignInState = ReturnType<typeof useSignIn>;
