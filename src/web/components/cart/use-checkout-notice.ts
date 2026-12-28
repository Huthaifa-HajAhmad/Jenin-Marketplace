import { useEffect, useRef, useState } from 'react';

export type CheckoutNotice = {
  text: string;
  focus?: boolean;
  tone?: 'success' | 'warning';
  action?: 'cart';
};

/** The page's status message. A notice marked "focus" also moves keyboard and screen reader focus to it. */
export function useCheckoutNotice() {
  const [notice, setNotice] = useState<CheckoutNotice | null>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (notice?.focus) statusRef.current?.focus();
  }, [notice]);
  return { notice, setNotice, statusRef };
}
