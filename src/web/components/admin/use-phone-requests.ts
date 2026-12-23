import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PendingPhoneRequest } from '@shared/contracts/api';
import { confirmAdminPhoneRequest, fetchAdminPhoneRequests } from '@web/lib/api';
import { invalidateAfterAdminMutation, queryKeys } from '@web/lib/query-keys';

/** How the visitor proved that the number is theirs. It is saved with the confirmation. */
export type PhoneProof = 'رسالة واتساب' | 'مكالمة واردة';

/** Visitors waiting for staff. A request lives for 30 minutes and its visitor is waiting, so the list refreshes every five seconds. */
export function usePhoneRequests(userId: string | null, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.adminPhoneRequests(), userId],
    queryFn: fetchAdminPhoneRequests,
    refetchInterval: 5_000,
    enabled,
  });
}

export function useConfirmPhone() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ request, proof }: { request: PendingPhoneRequest; proof: PhoneProof }) =>
      confirmAdminPhoneRequest({ reference: request.reference, senderPhone: request.phoneE164, note: proof }),
    // A failure usually means the request has just expired, so the list refreshes in both cases.
    onSettled: () => invalidateAfterAdminMutation(qc),
  });
}
