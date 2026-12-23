import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deleteAccount, logout } from '@web/lib/api';
import { clearCheckoutHold } from '@web/lib/checkout-hold';
import { clearPendingPhoneState } from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';

/**
 * Signs out (false) or deletes the account (true). Afterwards every cached answer except
 * "who am I" is dropped, so the next user on this device sees none of this user's data.
 */
export function useEndSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (removeAccount: boolean) => (removeAccount ? deleteAccount() : logout()),
    onSuccess: () => {
      clearPendingPhoneState();
      clearCheckoutHold();
      qc.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
      qc.getMutationCache().clear();
      qc.setQueryData(queryKeys.me(), { user: null });
    },
  });
}
