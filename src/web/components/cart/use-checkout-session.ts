import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { CheckoutNotice } from '@web/components/cart/use-checkout-notice';
import { clearCheckoutHold, readCheckoutHold, registerCheckoutHold, type CheckoutHold } from '@web/lib/checkout-hold';
import { invalidateAfterOrderMutation } from '@web/lib/query-keys';

type SetNotice = (notice: CheckoutNotice) => void;

function initialHold(searchParams: URLSearchParams): CheckoutHold | null {
  const checkoutSessionId = searchParams.get('session');
  const expiresAt = searchParams.get('expiresAt');
  const saved = readCheckoutHold();
  // The saved hold also knows how the order is delivered, which the link does not say.
  if (!checkoutSessionId || !expiresAt || saved?.checkoutSessionId === checkoutSessionId) return saved;
  return { checkoutSessionId, expiresAt };
}

/**
 * The 10-minute checkout hold and the clock the page counts down with. A link with
 * ?session=...&expiresAt=... resumes that hold; otherwise the saved hold is used.
 */
export function useCheckoutSession(searchParams: URLSearchParams, setNotice: SetNotice) {
  const [activeSession, setActiveSession] = useState<CheckoutHold | null>(() => initialHold(searchParams));
  const [focusSubmit, setFocusSubmit] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const endSession = useCallback(() => {
    clearCheckoutHold();
    setActiveSession(null);
    setFocusSubmit(false);
  }, []);
  function beginSession(session: CheckoutHold, text: string) {
    setActiveSession(session);
    setFocusSubmit(true);
    setNotice({ text });
  }
  /** True when the server's list of cancelled holds includes ours. No list means every hold was cancelled. */
  function isCancelledBy(cancelledIds: string[] | undefined) {
    return Boolean(activeSession && (!cancelledIds || cancelledIds.includes(activeSession.checkoutSessionId)));
  }

  return { activeSession, setActiveSession, focusSubmit, nowMs, setNowMs, endSession, beginSession, isCancelledBy };
}

export type CheckoutSession = ReturnType<typeof useCheckoutSession>;

/**
 * Ticks once a second while a hold or an inspection decision is counting down,
 * shows the hold in the header on every page, and ends the hold when its time is up.
 */
export function useCheckoutClock({ session, hasDecisionTimer, setNotice }: {
  session: CheckoutSession;
  hasDecisionTimer: boolean;
  setNotice: SetNotice;
}) {
  const qc = useQueryClient();
  const { activeSession, nowMs, setNowMs, endSession } = session;

  useEffect(() => {
    if (!activeSession && !hasDecisionTimer) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeSession, hasDecisionTimer, setNowMs]);

  // A hold that has already run out (for example from an old link) is never shown in the header.
  useEffect(() => {
    if (activeSession && Date.parse(activeSession.expiresAt) > Date.now()) registerCheckoutHold(activeSession);
  }, [activeSession]);

  useEffect(() => {
    if (!activeSession || Date.parse(activeSession.expiresAt) > nowMs) return;
    endSession();
    setNotice({ text: 'انتهت مهلة حجز القطع. ابدأ إتمام الطلب من جديد.', tone: 'warning', focus: true });
    void invalidateAfterOrderMutation(qc);
  }, [activeSession, nowMs, qc, endSession, setNotice]);
}
