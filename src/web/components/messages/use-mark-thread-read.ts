import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { markThreadRead } from '@web/lib/api';

/**
 * Tells the server that the conversation was seen, once per newest message.
 * Pass no message id while the messages are loading or not on the screen yet.
 */
export function useMarkThreadRead(threadId: string | undefined, newestMessageId: string | undefined) {
  const client = useQueryClient();
  const { mutate } = useMutation({
    mutationFn: (id: string) => markThreadRead(id),
    onSuccess: () =>
      Promise.all(['threads', 'notifications', 'nav-counts'].map((root) => client.invalidateQueries({ queryKey: [root] }))),
  });
  useEffect(() => {
    if (threadId && newestMessageId) mutate(threadId);
  }, [threadId, newestMessageId, mutate]);
}
