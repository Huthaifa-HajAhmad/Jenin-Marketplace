import { MessageCircle } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Inbox } from '@web/components/messages/Inbox';
import { buttonClass, Card, EmptyState } from '@web/components/ui';
import { useMe } from '@web/lib/use-shell';

/**
 * Inbox at /messages; /messages?threadId=... opens one conversation. On phones
 * the list and the conversation take turns; from 1024px they sit side by side.
 */
export function MessagesPage() {
  const [searchParams] = useSearchParams();
  const { data: meData, isLoading: meLoading } = useMe();
  const user = meData?.user ?? null;

  if (meLoading) return <p className="text-body text-ink-muted">جاري التحميل...</p>;

  if (!user?.phoneVerified) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          icon={MessageCircle}
          title="سجّل الدخول لقراءة رسائلك"
          action={<Link to="/auth" className={buttonClass()}>تأكيد رقم الهاتف</Link>}
        />
      </Card>
    );
  }

  return (
    <section className="space-y-4">
      <h1 className="m-0 text-title font-bold text-ink">الرسائل</h1>
      <Inbox userId={user.id} activeId={searchParams.get('threadId')} />
    </section>
  );
}
