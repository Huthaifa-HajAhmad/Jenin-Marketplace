import { Bell, Lock } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { FavoritesAndPrefsSection } from '@web/components/notifications/FavoritesAndPrefsSection';
import { NotificationInboxSection } from '@web/components/notifications/NotificationInboxSection';
import { SavedSearchesSection } from '@web/components/notifications/SavedSearchesSection';
import { buttonClass, Card, EmptyState } from '@web/components/ui';
import { useAccount } from '@web/lib/use-account';

function NotificationsHeader() {
  return (
    <header className="flex items-center gap-2.5">
      <Bell className="size-6 shrink-0 text-brand" aria-hidden="true" />
      <h1 className="m-0 text-title font-bold text-ink">الإشعارات</h1>
    </header>
  );
}

/** Saved searches, the inbox, favourites and notification preferences, for adults with a confirmed phone. */
export function NotificationsPage() {
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q')?.trim() ?? '';
  const { me, user } = useAccount();
  const isVerified = Boolean(user && user.phoneVerified && user.isAdultConfirmed);

  if (me.isLoading) {
    return (
      <p role="status" className="text-body text-ink-muted">
        جارٍ التحميل...
      </p>
    );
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
      <SavedSearchesSection userId={user.id} initialQuery={initialQuery} />
      <NotificationInboxSection userId={user.id} />
      <FavoritesAndPrefsSection userId={user.id} />
    </div>
  );
}
