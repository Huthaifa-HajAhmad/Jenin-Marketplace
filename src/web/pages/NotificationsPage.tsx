import { Bell, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { NotificationInboxSection } from '@web/components/notifications/NotificationInboxSection';
import { NotificationPrefsCard } from '@web/components/notifications/NotificationPrefsCard';
import { buttonClass, Card, EmptyState, PageTitle } from '@web/components/ui';
import { PageLoading } from '@web/components/ui/PageLoading';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { useAccount } from '@web/lib/use-account';

function NotificationsHeader() {
  return <PageTitle icon={Bell}>الإشعارات</PageTitle>;
}

/** The inbox and notification preferences, for adults with a verified account. */
export function NotificationsPage() {
  const { me, user, verified } = useAccount();
  const isVerified = Boolean(user && verified && user.isAdultConfirmed);

  if (me.isLoading) {
    return <PageLoading />;
  }

  if (!isVerified || !user) {
    return (
      <div className="space-y-6">
        <NotificationsHeader />
        <Card>
          <EmptyState
            icon={Lock}
            title="سجّل الدخول لعرض الإشعارات"
            action={
              <Link to={SIGN_IN_AND_RETURN} className={buttonClass({ variant: 'primary' })}>
                سجّل الدخول للمتابعة
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <NotificationsHeader />
      <NotificationInboxSection userId={user.id} />
      <NotificationPrefsCard userId={user.id} />
    </div>
  );
}
