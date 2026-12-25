import { useQueryClient } from '@tanstack/react-query';
import type { fetchMe } from '@web/lib/api';
import { clearPendingPhoneState } from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';

/** Opens the account after a sign-in: drops everything loaded for the visitor before, then shows the new account. */
export function useEnterAccount() {
  const qc = useQueryClient();
  return (account: Awaited<ReturnType<typeof fetchMe>>) => {
    clearPendingPhoneState();
    qc.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
    qc.getMutationCache().clear();
    qc.setQueryData(queryKeys.me(), account);
  };
}
