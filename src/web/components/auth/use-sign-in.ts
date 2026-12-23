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

/** What the server sent after "continue": a WhatsApp reference, or (in local development) the code itself. */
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

interface VerifyInput {
  phone: string;
  waitsForStaff: boolean;
  setAutoPollStopped: (stopped: boolean) => void;
  codeInput: RefObject<HTMLInputElement | null>;
}

/**
 * Signs in with the code, or checks whether staff confirmed the number. "Still waiting for
 * staff" is not an error, so it stays silent; any other failure stops the automatic checks.
 */
function useVerifyMutation({ phone, waitsForStaff, setAutoPollStopped, codeInput }: VerifyInput) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { code?: string; auto?: boolean }) => verifyOtp({ phone, code: vars.code ?? '' }),
    onError: (err) => {
      if (waitsForStaff && err.message.includes(WAITING_FOR_STAFF)) return;
      setAutoPollStopped(true);
      codeInput.current?.select();
    },
    onSuccess: (res) => {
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

/** All state of sign-in: the phone number, the confirm step and the automatic staff check. */
export function useSignIn() {
  const phoneInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [restored] = useState(() => readPendingPhoneState());
  const [phone, setPhone] = useState(restored?.phone ?? '');
  const [otp, setOtp] = useState<OtpStep | null>(() => restoredOtpStep(restored));
  const [autoPollStopped, setAutoPollStopped] = useState(false);
  const [code, setCode] = useState('');
  const waitsForStaff = Boolean(otp?.reference);
  const verify = useVerifyMutation({ phone, waitsForStaff, setAutoPollStopped, codeInput });

  /** Starts a fresh confirm step (or none) and forgets the previous attempt. */
  const resetStep = (step: OtpStep | null) => {
    setCode('');
    setAutoPollStopped(false);
    verify.reset();
    setOtp(step);
  };
  const request = useRequestMutation(phone, phoneInput, resetStep);

  useStaffConfirmationPoll({ waitsForStaff, stopped: autoPollStopped, isChecking: verify.isPending, check: verify.mutate });
  useEffect(() => {
    if (otp && !otp.reference) codeInput.current?.focus();
  }, [otp]);

  const isWaitingConflict = waitsForStaff && Boolean(verify.error?.message.includes(WAITING_FOR_STAFF));
  return {
    phoneInput, codeInput, phone, setPhone, otp, code, setCode, waitsForStaff, autoPollStopped,
    verify, request,
    visibleVerifyError: isWaitingConflict ? undefined : verify.error?.message,
    /** Sends only the digits, so a pasted "123 456" or "١٢٣-٤٥٦" works. */
    submitCode: (value: string) => verify.mutate({ code: normalizeDigits(value).replace(/\D/g, '') }),
    /** After a failure, checks once more and restarts the automatic checks. */
    retryCheck: () => {
      setAutoPollStopped(false);
      verify.mutate({});
    },
    changeNumber: () => {
      clearPendingPhoneState();
      resetStep(null);
      window.setTimeout(() => phoneInput.current?.focus());
    },
  };
}

export type SignInState = ReturnType<typeof useSignIn>;
