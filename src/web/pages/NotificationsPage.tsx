import { useQuery } from '@tanstack/react-query';
import { Bell, Lock } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { FavoritesAndPrefsSection } from '@web/components/notifications/FavoritesAndPrefsSection';
import { NotificationInboxSection } from '@web/components/notifications/NotificationInboxSection';
import { SavedSearchesSection } from '@web/components/notifications/SavedSearchesSection';
import { fetchMe } from '@web/lib/api';

export function NotificationsPage() {
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q')?.trim() ?? '';

  const { data: meData, isLoading } = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
  });

  const user = meData?.user;
  const isVerified = Boolean(user && user.phoneVerified && user.isAdultConfirmed);

  if (isLoading) {
    return <p className="text-sm text-[#4c5750]">جاري التحميل...</p>;
  }

  if (!isVerified) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-[#d7dfd9] bg-white p-6 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#e6f0ea] text-[#24553c]">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-[#1c2b23]">الإشعارات والبحث المحفوظ</h1>
        <p className="text-sm text-[#4c5750]">
          يتطلب عرض صندوق الإشعارات وحفظ عمليات البحث والمفضلة توثيق رقم الهاتف (+970 / +972) وتأكيد العمر 18+.
        </p>
        <Link
          to="/auth"
          className="inline-flex items-center justify-center rounded-xl bg-[#24553c] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1e4631]"
        >
          دخول وتوثيق الهاتف
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6" dir="rtl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Bell className="h-6 w-6 text-[#24553c]" />
          <div>
            <h1 className="text-2xl font-bold text-[#1c2b23]">الإشعارات والبحث المحفوظ</h1>
            <p className="text-xs text-[#4c5750]">
              تخفي شاشة القفل تفاصيل الأسعار والقطع والتبرعات الخاصة افتراضياً لحماية خصوصيتك.
            </p>
          </div>
        </div>
      </header>

      <SavedSearchesSection initialQuery={initialQuery} />
      <NotificationInboxSection />
      <FavoritesAndPrefsSection />
    </div>
  );
}
