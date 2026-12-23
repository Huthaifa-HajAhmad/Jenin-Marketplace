import { Bell, Lock } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { NotificationInboxSection } from '@web/components/notifications/NotificationInboxSection';
import { NotificationPrefsCard } from '@web/components/notifications/NotificationPrefsCard';
import { SavedSearchesSection } from '@web/components/notifications/SavedSearchesSection';
import { buttonClass, Card, EmptyState } from '@web/components/ui';
import { PageLoading } from '@web/components/ui/PageLoading';
import { useAccount } from '@web/lib/use-account';

function NotificationsHeader() {
  return (
    <header className="flex items-center gap-2.5">
      <Bell className="size-6 shrink-0 text-brand" aria-hidden="true" />
      <h1 className="text-title font-bold text-ink">الإشعارات</h1>
    </header>
  );
}

/** The inbox, saved searches and notification preferences, for adults with a confirmed phone. */
export function NotificationsPage() {
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q')?.trim() ?? '';
  const { me, user } = useAccount();
  const isVerified = Boolean(user && user.phoneVerified && user.isAdultConfirmed);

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
            title="تأكيد رقم الهاتف مطلوب"
            action={
              <Link to="/auth" className={buttonClass({ variant: 'primary' })}>
                دخول وتوثيق الهاتف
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
      {/* "حفظ البحث" on the browse page leads here with the search text, so that form comes first then. */}
      {initialQuery && <SavedSearchesSection userId={user.id} initialQuery={initialQuery} />}
      <NotificationInboxSection userId={user.id} />
      {!initialQuery && <SavedSearchesSection userId={user.id} initialQuery="" />}
      <NotificationPrefsCard userId={user.id} />
    </div>
  );
}
