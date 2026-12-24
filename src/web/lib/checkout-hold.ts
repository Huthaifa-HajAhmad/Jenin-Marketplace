/**
 * Remembers the active checkout hold (the minutes during which the cart items
 * are reserved) so the header can show a countdown on every page, not only on /cart.
 */
const STORAGE_KEY = 'jenin_checkout_hold';
const CHANGE_EVENT = 'jenin:checkout-hold';

export interface CheckoutHold {
  checkoutSessionId: string;
  expiresAt: string;
  /** Unknown for a hold opened from an old link; the server then says whether it needs an address. */
  fulfillmentMethod?: string;
}

export function registerCheckoutHold(hold: CheckoutHold): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(hold));
  } catch {
    // Ignore blocked sessionStorage.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function clearCheckoutHold(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore blocked sessionStorage.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Returns the hold while it is still running; an expired hold is removed. */
export function readCheckoutHold(nowMs = Date.now()): CheckoutHold | null {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let hold: Partial<CheckoutHold>;
  try {
    hold = JSON.parse(raw) as Partial<CheckoutHold>;
  } catch {
    clearCheckoutHold();
    return null;
  }
  if (!hold || typeof hold.checkoutSessionId !== 'string' || !(Date.parse(hold.expiresAt ?? '') > nowMs)) {
    clearCheckoutHold();
    return null;
  }
  return hold as CheckoutHold;
}

/** Calls listener whenever a hold is registered or cleared in this tab. Returns an unsubscribe function. */
export function subscribeCheckoutHold(listener: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, listener);
  return () => window.removeEventListener(CHANGE_EVENT, listener);
}
