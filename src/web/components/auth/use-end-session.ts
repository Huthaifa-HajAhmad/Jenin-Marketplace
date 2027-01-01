import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deleteAccount, type fetchMe, logout } from '@web/lib/api';
import { clearListingDraft } from '@web/components/listings/create/draft-storage';
import { clearWelcomePending } from '@web/components/auth/onboarding/is-onboarding';
import { clearCheckoutHold } from '@web/lib/checkout-hold';
import {
  clearGoogleLinkOutcome,
  clearPendingGoogleState,
  clearPendingPhoneState,
} from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';

/** This device's push subscription, or null when there is none or the browser cannot say. */
async function devicePushSubscription(): Promise<PushSubscription | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    return (await registration?.pushManager.getSubscription()) ?? null;
  } catch {
    // Sign-out must never fail because browser Push API is unavailable.
    return null;
  }
}

/**
 * Signs out (false) or deletes the account (true). Afterwards every cached answer except
 * "who am I" is dropped, so the next user on this device sees none of this user's data.
 */
export function useEndSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (removeAccount: boolean) => {
      const push = await devicePushSubscription();
      // The server forgets the subscription only if this succeeds (deleting an account drops
      // all of its subscriptions), so a failure leaves notifications working.
      const result = await (removeAccount ? deleteAccount() : logout(push?.endpoint));
      await push?.unsubscribe().catch(() => undefined);
      return result;
    },
    onSuccess: () => {
      clearPendingPhoneState();
      clearPendingGoogleState();
      clearGoogleLinkOutcome();
      clearCheckoutHold();
      clearListingDraft();
      clearWelcomePending();
      qc.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
      qc.getMutationCache().clear();
      const current = qc.getQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me());
      qc.setQueryData(queryKeys.me(), {
        user: null,
        theme: current?.theme,
        ...(current?.googleClientId ? { googleClientId: current.googleClientId } : {}),
        ...(current?.inviteOnly ? { inviteOnly: current.inviteOnly } : {}),
      });
    },
  });
}
