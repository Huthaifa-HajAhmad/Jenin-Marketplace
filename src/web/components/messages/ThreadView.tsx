import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Notice, errorText } from '@web/components/listings/Notice';
import { MessageComposer } from '@web/components/messages/MessageComposer';
import { MessageList } from '@web/components/messages/MessageList';
import { useMarkThreadRead } from '@web/components/messages/use-mark-thread-read';
import { useSendMessage } from '@web/components/messages/use-send-message';
import { fetchThreadMessages, type ThreadSummary } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** One open conversation: listing link, messages, and the reply box. */
export function ThreadView({ thread, userId }: { thread: ThreadSummary; userId: string }) {
  const messages = useQuery({
    queryKey: queryKeys.threadMessages(userId, thread.id),
    queryFn: () => fetchThreadMessages(thread.id),
    refetchInterval: 10_000,
  });
  useMarkThreadRead(thread.id, messages.data?.messages.at(-1)?.id);
  const send = useSendMessage(userId, thread.listingId, thread.id);
  const sendError = errorText(send.error);
  const isBuyer = thread.viewerRole === 'buyer';

  return (
    <section aria-labelledby="thread-title" className="flex flex-col gap-4">
      <header className="flex items-center gap-3 border-b border-line pb-3">
        <Link to="/messages" aria-label="كل المحادثات" className="flex size-11 items-center justify-center rounded-full text-ink-muted hover:bg-sunken lg:hidden">
          <ArrowRight className="size-5 ltr:rotate-180" aria-hidden="true" />
        </Link>
        <div className="min-w-0">
          <h2 id="thread-title" className="truncate text-heading font-bold text-ink"><bdi>{thread.counterpartyAlias}</bdi></h2>
          <Link to={`/items/${thread.listingId}`} className="block truncate text-caption font-medium text-ink underline underline-offset-4">
            {thread.listingTitleAr}
          </Link>
        </div>
      </header>

      {messages.isLoading && <p className="text-caption text-ink-muted">جاري تحميل الرسائل...</p>}
      {messages.isError && <Notice tone="error">{messages.error.message}</Notice>}
      {messages.data && <MessageList messages={messages.data.messages} viewerId={userId} />}

      <MessageComposer
        onSend={(payload, options) => send.mutate(payload, options)}
        isPending={send.isPending}
        showPrompts={isBuyer}
        inputLabel={isBuyer ? 'رسالة للبائع' : 'رسالة للمشتري'}
        placeholder="اكتب ردّك..."
      />
      {sendError && <Notice tone="error">{sendError}</Notice>}
    </section>
  );
}
