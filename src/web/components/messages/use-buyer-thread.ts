import { useQuery } from '@tanstack/react-query';
import { fetchThreadMessages, fetchThreads } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** The buyer's own thread about one listing (if one exists yet) and its messages. */
export function useBuyerThread(listingId: string, userId: string) {
  const threads = useQuery({
    queryKey: queryKeys.threads(userId, listingId),
    queryFn: () => fetchThreads({ listingId }),
  });
  const thread = threads.data?.items.find((t) => t.viewerRole === 'buyer');
  const threadId = thread?.id ?? '';
  const messages = useQuery({
    queryKey: queryKeys.threadMessages(userId, threadId),
    queryFn: () => fetchThreadMessages(threadId),
    enabled: Boolean(thread),
    refetchInterval: 10_000,
  });
  return { threads, thread, messages };
}
