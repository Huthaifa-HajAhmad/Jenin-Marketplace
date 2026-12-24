import { formatPalestineDateTime } from '@web/lib/formatters';

export interface ThreadMessage {
  id: string;
  senderId: string;
  senderAlias: string;
  bodyAr: string;
  createdAt: string;
}

/** Chat bubbles: the viewer's own messages sit at the inline start, the other side's at the end. */
export function MessageList({ messages, viewerId }: { messages: ThreadMessage[]; viewerId: string }) {
  return (
    <ol className="flex list-none flex-col gap-2 p-0">
      {messages.map((message) => {
        const isMine = message.senderId === viewerId;
        return (
          <li
            key={message.id}
            className={`max-w-[85%] rounded-tile px-3 py-2 ${
              isMine ? 'self-start bg-brand-soft text-ink' : 'self-end bg-sunken text-ink'
            }`}
          >
            <p dir="auto" className="text-body whitespace-pre-line">{message.bodyAr}</p>
            <p className="mt-1 text-micro text-ink-muted">
              {isMine ? 'أنت' : <bdi>{message.senderAlias}</bdi>} · {formatPalestineDateTime(message.createdAt)}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
