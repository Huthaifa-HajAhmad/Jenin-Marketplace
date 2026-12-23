import { useMutation, useQueryClient } from '@tanstack/react-query';
import { sendMessage } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';
import type { MessagePayload } from '@web/components/messages/MessageComposer';

/**
 * Sends one message on a listing. Passing threadId keeps the reply in the same
 * conversation; without it the server opens (or reuses) the buyer's thread.
 * Afterwards the thread list, its messages and the unread counters reload.
 */
export function useSendMessage(userId: string | null, listingId: string, threadId: string | undefined) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: MessagePayload) => sendMessage(listingId, { ...payload, threadId }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['threads', userId] }),
        client.invalidateQueries({ queryKey: ['thread-messages', userId] }),
        client.invalidateQueries({ queryKey: queryKeys.navCounts(userId) }),
      ]),
  });
}
