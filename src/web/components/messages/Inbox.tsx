import { useQuery } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Notice } from '@web/components/listings/Notice';
import { ThreadList } from '@web/components/messages/ThreadList';
import { ThreadView } from '@web/components/messages/ThreadView';
import { Button, buttonClass, Card, EmptyState } from '@web/components/ui';
import { fetchThreads, type ThreadSummary } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** On phones the list and the open conversation take turns; from 1024px they sit side by side. */
function ThreadPanes({ items, activeThread, userId }: { items: ThreadSummary[]; activeThread: ThreadSummary | undefined; userId: string }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className={`overflow-hidden rounded-card bg-surface shadow-card lg:col-span-5 ${activeThread ? 'max-lg:hidden' : ''}`}>
        <ThreadList threads={items} activeId={activeThread?.id ?? null} />
      </div>
      <Card tier="raised" as="div" className={`lg:col-span-7 ${activeThread ? '' : 'max-lg:hidden'}`}>
        {activeThread ? (
          <ThreadView key={activeThread.id} thread={activeThread} userId={userId} />
        ) : (
          <EmptyState icon={MessageCircle} title="اختر محادثة" headingLevel={2} />
        )}
      </Card>
    </div>
  );
}

/** The signed-in user's conversations. activeId comes from ?threadId=... and opens that conversation. */
export function Inbox({ userId, activeId }: { userId: string; activeId: string | null }) {
  const threads = useQuery({
    queryKey: queryKeys.threads(userId),
    queryFn: () => fetchThreads(),
    refetchInterval: 30_000,
  });
  const items = threads.data?.items ?? [];

  if (threads.isLoading) return <p className="text-body text-ink-muted">جاري تحميل المحادثات...</p>;
  if (threads.isError) {
    return (
      <Card className="space-y-3">
        <Notice tone="error">{threads.error.message}</Notice>
        <Button size="sm" variant="secondary" onClick={() => void threads.refetch()}>إعادة المحاولة</Button>
      </Card>
    );
  }
  if (items.length === 0) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-group">
        <h2 className="text-heading font-semibold text-ink">لا توجد محادثات بعد</h2>
        <Link to="/" className={buttonClass({ size: 'sm' })}>تصفّح القطع</Link>
      </Card>
    );
  }
  return <ThreadPanes items={items} activeThread={items.find((thread) => thread.id === activeId)} userId={userId} />;
}
