import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  invalidateAfterAdminMutation,
  invalidateAfterDisputeMutation,
  invalidateAfterListingMutation,
  invalidateAfterOrderMutation,
} from '@web/lib/query-keys';

/**
 * A staff action (approve, refund, mark paid...). When it finishes (even with an error), every screen that
 * can show the changed data is refreshed: admin queues, orders, listings and disputes.
 */
export function useStaffAction<Variables = void, Result = unknown>(action: (variables: Variables) => Promise<Result>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: action,
    // On failure too: a failed payment can still leave a new item in the payment review queue.
    onSettled: () =>
      Promise.all([
        invalidateAfterAdminMutation(client),
        invalidateAfterOrderMutation(client),
        invalidateAfterListingMutation(client),
        invalidateAfterDisputeMutation(client),
      ]),
  });
}
