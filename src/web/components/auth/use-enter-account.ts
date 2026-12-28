import { useQueryClient } from '@tanstack/react-query';
import type { fetchMe } from '@web/lib/api';
import {
  clearPendingGoogleState,
  clearPendingPhoneState,
  saveGoogleLinkOutcome,
  type GoogleLinkOutcome,
} from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';

type EnterAccountPayload = Awaited<ReturnType<typeof fetchMe>> & {
  googleLinkOutcome?: GoogleLinkOutcome;
};

/** Opens the account after a sign-in: drops everything loaded for the visitor before, then shows the new account. */
export function useEnterAccount() {
  const qc = useQueryClient();
  return (account: EnterAccountPayload) => {
    clearPendingPhoneState();
    const { googleLinkOutcome, ...meData } = account;
    if (googleLinkOutcome) {
      saveGoogleLinkOutcome(googleLinkOutcome);
      clearPendingGoogleState();
    } else if (meData.user?.isAdultConfirmed) {
      clearPendingGoogleState();
    }
    qc.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
    qc.getMutationCache().clear();
    qc.setQueryData(queryKeys.me(), meData);
  };
}
