import { FavoritesCard } from '@web/components/notifications/FavoritesCard';
import { NotificationPrefsCard } from '@web/components/notifications/NotificationPrefsCard';

interface FavoritesAndPrefsSectionProps {
  userId?: string | null;
}

/** The favourites list followed by the notification preferences. */
export function FavoritesAndPrefsSection({ userId = null }: FavoritesAndPrefsSectionProps) {
  return (
    <div className="space-y-6">
      <FavoritesCard userId={userId} />
      <NotificationPrefsCard userId={userId} />
    </div>
  );
}
