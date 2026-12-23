import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deleteAccount, logout } from '@web/lib/api';
import { clearListingDraft } from '@web/components/listings/create/draft-storage';
import { clearCheckoutHold } from '@web/lib/checkout-hold';
import { clearPendingPhoneState } from '@web/lib/http';
import { unsubscribePushApi } from '@web/lib/notification-api';
import { queryKeys } from '@web/lib/query-keys';

async function unsubscribeDevicePushOnSignOut(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const existing = await registration?.pushManager.getSubscription();
    if (!existing) return;
    await unsubscribePushApi(existing.endpoint).catch(() => undefined);
    await existing.unsubscribe().catch(() => undefined);
  } catch {
    // Sign-out must never fail because browser Push API is unavailable.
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
      await unsubscribeDevicePushOnSignOut();
      return removeAccount ? deleteAccount() : logout();
    },
    onSuccess: () => {
      clearPendingPhoneState();
      clearCheckoutHold();
      clearListingDraft();
      qc.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
      qc.getMutationCache().clear();
      qc.setQueryData(queryKeys.me(), { user: null });
    },
  });
}
