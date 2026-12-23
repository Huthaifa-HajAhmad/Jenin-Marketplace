import { useEffect, useRef } from 'react';

interface PollInput {
  waitsForStaff: boolean;
  stopped: boolean;
  isChecking: boolean;
  check: (options: { auto: true }) => void;
}

/**
 * While the visitor waits for staff to confirm their number over WhatsApp, asks the server
 * every 3 seconds, and again at once when they come back to this tab.
 */
export function useStaffConfirmationPoll({ waitsForStaff, stopped, isChecking, check }: PollInput) {
  const lastAutoCheckRef = useRef(0);
  const checkRef = useRef(check);
  useEffect(() => {
    checkRef.current = check;
  }, [check]);
  useEffect(() => {
    if (!waitsForStaff || stopped) return;
    const canCheck = () => document.visibilityState === 'visible' && !isChecking;
    const recheck = () => {
      const nowMs = Date.now();
      // Focus and visibility events often fire together; skip a second check within 1.5 seconds.
      if (canCheck() && nowMs - lastAutoCheckRef.current > 1_500) {
        lastAutoCheckRef.current = nowMs;
        checkRef.current({ auto: true });
      }
    };
    const timer = window.setInterval(() => {
      if (canCheck()) {
        lastAutoCheckRef.current = Date.now();
        checkRef.current({ auto: true });
      }
    }, 3_000);
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [waitsForStaff, stopped, isChecking]);
}
