import { MessageSquare } from 'lucide-react';
import { Link } from 'react-router-dom';
import { MessageComposer } from '@web/components/messages/MessageComposer';
import { MessageList } from '@web/components/messages/MessageList';
import { useBuyerThread } from '@web/components/messages/use-buyer-thread';
import { useMarkThreadRead } from '@web/components/messages/use-mark-thread-read';
import { useSendMessage } from '@web/components/messages/use-send-message';
import { Notice, errorText } from '@web/components/listings/Notice';
import { useHasBeenSeen } from '@web/lib/use-has-been-seen';

/** The buyer's conversation with the seller about one listing, loaded from the server. */
export function ListingChat({ listingId, userId }: { listingId: string; userId: string }) {
  const { threads, thread, messages } = useBuyerThread(listingId, userId);
  const send = useSendMessage(userId, listingId, thread?.id);
  const sendError = errorText(send.error);
  // The chat sits low on the product page, so its messages count as read only once the buyer scrolls to them.
  const { ref, seen } = useHasBeenSeen<HTMLElement>();
  useMarkThreadRead(thread?.id, seen ? messages.data?.messages.at(-1)?.id : undefined);

  return (
    <section ref={ref} aria-labelledby="listing-chat-title" className="space-y-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="listing-chat-title" className="flex items-center gap-1.5 text-subhead font-semibold text-ink">
          <MessageSquare className="size-4 text-brand" aria-hidden="true" />
          اسأل البائع
        </h2>
        {thread && (
          <Link to={`/messages?threadId=${encodeURIComponent(thread.id)}`} className="text-caption font-medium text-ink underline underline-offset-4">
            فتح المحادثة
          </Link>
        )}
      </div>
      {(threads.isError || messages.isError) && (
        <Notice tone="error">{errorText(threads.error ?? messages.error)}</Notice>
      )}
      {messages.data && messages.data.messages.length > 0 && (
        <MessageList messages={messages.data.messages.slice(-4)} viewerId={userId} />
      )}
      <MessageComposer
        onSend={(payload, options) => send.mutate(payload, options)}
        isPending={send.isPending}
        inputLabel="رسالة للبائع"
        placeholder="اسأل عن القياس أو الحالة..."
      />
      {sendError && <Notice tone="error">{sendError}</Notice>}
    </section>
  );
}
