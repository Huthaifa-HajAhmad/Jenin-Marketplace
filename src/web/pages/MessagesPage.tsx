import { MessageCircle } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Inbox } from '@web/components/messages/Inbox';
import { buttonClass, Card, EmptyState, PageTitle } from '@web/components/ui';
import { PageLoading } from '@web/components/ui/PageLoading';
import { isAccountVerified } from '@web/lib/auth-api';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { useMe } from '@web/lib/use-shell';

/**
 * Inbox at /messages; /messages?threadId=... opens one conversation. On phones
 * the list and the conversation take turns; from 1024px they sit side by side.
 */
export function MessagesPage() {
  const [searchParams] = useSearchParams();
  const { data: meData, isLoading: meLoading } = useMe();
  const user = meData?.user ?? null;

  if (meLoading) return <PageLoading />;

  if (!user || !isAccountVerified(user)) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          icon={MessageCircle}
          title="سجّل الدخول لقراءة رسائلك"
          action={<Link to={SIGN_IN_AND_RETURN} className={buttonClass()}>سجّل الدخول للمتابعة</Link>}
        />
      </Card>
    );
  }

  return (
    <section className="space-y-4">
      <PageTitle icon={MessageCircle}>الرسائل</PageTitle>
      <Inbox userId={user.id} activeId={searchParams.get('threadId')} />
    </section>
  );
}
