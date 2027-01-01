import { ImageOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ThreadSummary } from '@web/lib/api';
import { formatPalestineDateTime } from '@web/lib/formatters';

/** The inbox: one row per conversation, newest first as the server sends them. */
export function ThreadList({ threads, activeId }: { threads: ThreadSummary[]; activeId: string | null }) {
  return (
    <ul className="list-none divide-y divide-line p-0">
      {threads.map((thread) => {
        const isActive = thread.id === activeId;
        const hasUnread = thread.unreadCount > 0;
        return (
          <li key={thread.id}>
            <Link
              to={`/messages?threadId=${encodeURIComponent(thread.id)}`}
              aria-current={isActive ? 'true' : undefined}
              className={`flex gap-group p-tile-pad text-inherit no-underline transition-[background-color] duration-150 active:bg-brand-soft ${
                isActive ? 'bg-brand-soft' : 'hover:bg-brand-soft'
              }`}
            >
              {thread.listingThumbUrl ? (
                <img src={thread.listingThumbUrl} alt="" className="size-12 shrink-0 rounded-control object-cover outline outline-1 -outline-offset-1 outline-black/10" />
              ) : (
                <span className="flex size-12 shrink-0 items-center justify-center rounded-control bg-sunken text-ink-muted outline outline-1 -outline-offset-1 outline-black/10">
                  <ImageOff className="size-5" aria-hidden="true" />
                </span>
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-subhead font-semibold text-ink"><bdi>{thread.counterpartyAlias}</bdi></span>
                  <span className="shrink-0 text-micro text-ink-muted">
                    {formatPalestineDateTime(thread.lastMessageAt ?? thread.updatedAt)}
                  </span>
                </span>
                <span className="truncate text-caption text-ink-muted">{thread.listingTitleAr}</span>
                <span className="flex items-center justify-between gap-2">
                  <span className={`truncate text-caption text-ink ${hasUnread ? 'font-semibold' : ''}`}>
                    <bdi>{thread.lastMessageBody ?? 'لا توجد رسائل بعد'}</bdi>
                  </span>
                  {hasUnread && (
                    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-micro font-semibold text-white">
                      <bdi dir="ltr" className="tabular-nums">{thread.unreadCount}</bdi>
                      <span className="sr-only"> غير مقروءة</span>
                    </span>
                  )}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
