import { useState } from 'react';
import { Bell, Check, CheckCheck, ChevronLeft, Moon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { NOTIFICATION_CATEGORIES, NOTIFICATION_CATEGORY_LABELS_AR } from '@domain/notifications/rules';
import { InlineError } from '@web/components/InlineMessages';
import { useNotificationInbox, type NotificationInbox } from '@web/components/notifications/use-notification-inbox';
import { Badge, Button, Card, EmptyState, Segmented, Select } from '@web/components/ui';
import { formatPalestineDateTime } from '@web/lib/formatters';
import type { NotificationItemDto } from '@web/lib/notification-api';

interface NotificationInboxSectionProps {
  userId?: string | null;
}

type InboxProps = { inbox: NotificationInbox };

function InboxHeader({ inbox }: InboxProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Bell className="size-5 shrink-0 text-brand" aria-hidden="true" />
        <h1 className="text-title font-bold text-ink">صندوق الإشعارات</h1>
        <Badge tone="brand">
          غير مقروء:{' '}
          <bdi dir="ltr" className="tabular-nums">
            {inbox.unreadCount}
          </bdi>
        </Badge>
      </div>
      <Button variant="ghost" size="sm" disabled={inbox.unreadCount === 0 || inbox.markAll.isPending} onClick={() => inbox.markAll.mutate()}>
        <CheckCheck className="size-4" aria-hidden="true" />
        <span>تحديد الكل كمقروء</span>
      </Button>
    </div>
  );
}

/** How many notifications wait for quiet hours to end. */
function DeferredNote({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <div className="flex items-center gap-2 rounded-tile bg-sunken px-3.5 py-2.5 text-caption text-ink-muted">
      <Moon className="size-4 shrink-0 text-brand" aria-hidden="true" />
      <span>
        يوجد{' '}
        <bdi dir="ltr" className="font-semibold tabular-nums text-ink">
          {count}
        </bdi>{' '}
        إشعار مؤجّل خلال ساعات الهدوء وسيصل فور انتهائها.
      </span>
    </div>
  );
}

function InboxFilters({ inbox }: InboxProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Segmented
        mode="toggle"
        label="تصفية حسب حالة القراءة"
        value={inbox.readFilter}
        onChange={inbox.setReadFilter}
        options={[
          { value: 'all', label: 'الكل' },
          { value: 'unread', label: 'غير المقروء' },
        ]}
      />
      <Select
        aria-label="تصفية الإشعارات حسب التصنيف"
        value={inbox.category}
        onChange={(e) => inbox.setCategory(e.target.value)}
        wrapperClassName="min-w-[min(11rem,100%)] flex-1 sm:flex-initial"
      >
        <option value="all">جميع التصنيفات</option>
        {NOTIFICATION_CATEGORIES.map((cat) => (
          <option key={cat} value={cat}>
            {NOTIFICATION_CATEGORY_LABELS_AR[cat]}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** The title is the link, stretched over the whole card. Opening an unread notification also marks it as read. */
function ItemTitle({ item, onOpen }: { item: NotificationItemDto; onOpen: () => void }) {
  if (!item.actionPath) return item.titleAr;
  return (
    <Link to={item.actionPath} onClick={onOpen} className="text-inherit no-underline after:absolute after:inset-0 after:rounded-tile">
      {item.titleAr}
    </Link>
  );
}

function NotificationRow({ item, inbox }: InboxProps & { item: NotificationItemDto }) {
  const { markRead } = inbox;
  const isUnread = !item.readAt;
  return (
    <li
      className={`relative rounded-tile p-tile-pad transition-colors duration-150 ${
        isUnread ? 'bg-brand-soft/60 ring-1 ring-inset ring-brand-line' : 'bg-surface ring-1 ring-inset ring-line'
      } ${item.actionPath ? 'hover:bg-sunken' : ''}`}
    >
      <div className="flex items-center gap-related">
        <div className="min-w-0 flex-1 space-y-tight">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={item.category === 'donations' ? 'donation' : 'brand'}>{NOTIFICATION_CATEGORY_LABELS_AR[item.category]}</Badge>
            <span className="text-caption text-ink-muted">{formatPalestineDateTime(item.deliveredAt ?? item.createdAt)}</span>
          </div>
          <p className="text-subhead font-semibold text-ink">
            <ItemTitle item={item} onOpen={() => isUnread && markRead.mutate(item.id)} />
          </p>
          <p className="text-body text-ink-muted">{item.bodyAr}</p>
        </div>
        {isUnread && (
          <button
            type="button"
            aria-label={`تحديد كمقروء: ${item.titleAr}`}
            title="تحديد كمقروء"
            disabled={markRead.isPending}
            onClick={() => markRead.mutate(item.id)}
            className="relative z-10 flex size-11 shrink-0 items-center justify-center rounded-full text-brand hover:bg-surface"
          >
            <Check className="size-5" aria-hidden="true" />
          </button>
        )}
        {item.actionPath && <ChevronLeft className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />}
      </div>
    </li>
  );
}

function InboxList({ inbox, limit, onShowMore }: InboxProps & { limit: number; onShowMore: () => void }) {
  if (inbox.isLoading) {
    return (
      <p role="status" className="text-body text-ink-muted">
        جارٍ تحميل الإشعارات...
      </p>
    );
  }
  if (inbox.isError) {
    return (
      <div className="space-y-3">
        <InlineError>{inbox.error?.message ?? 'تعذّر تحميل الإشعارات.'}</InlineError>
        <Button size="sm" variant="secondary" onClick={() => void inbox.refetch()}>إعادة المحاولة</Button>
      </div>
    );
  }
  if (inbox.items.length === 0) return <EmptyState icon={Bell} title="لا توجد إشعارات مطابقة حالياً" headingLevel={3} />;
  const visible = inbox.items.slice(0, limit);
  const remaining = inbox.items.length - visible.length;
  return (
    <div className="space-y-3">
      <ul className="list-none space-y-related p-0">
        {visible.map((item) => (
          <NotificationRow key={item.id} item={item} inbox={inbox} />
        ))}
      </ul>
      {remaining > 0 && (
        <Button variant="secondary" size="sm" onClick={onShowMore} fullWidthOnMobile>
          عرض إشعارات أقدم
        </Button>
      )}
    </div>
  );
}

/** The notification inbox with read and category filters. */
export function NotificationInboxSection({ userId = null }: NotificationInboxSectionProps) {
  const inbox = useNotificationInbox(userId);
  const [limit, setLimit] = useState(6);
  return (
    <Card className="space-y-group">
      <InboxHeader inbox={inbox} />
      {inbox.mutationError && <InlineError>{(inbox.mutationError as Error).message}</InlineError>}
      <DeferredNote count={inbox.deferredCount} />
      <InboxFilters inbox={inbox} />
      <InboxList inbox={inbox} limit={limit} onShowMore={() => setLimit((n) => n + 10)} />
    </Card>
  );
}
