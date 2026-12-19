import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Lock, Moon } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_LABELS_AR,
} from '@domain/notifications/rules';
import { formatPalestineDateTime } from '@web/lib/formatters';
import {
  fetchNotifications,
  markAllNotificationsReadApi,
  markNotificationReadApi,
} from '@web/lib/notification-api';

export function NotificationInboxSection() {
  const qc = useQueryClient();
  const [category, setCategory] = useState<string>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['notifications', category, unreadOnly],
    queryFn: () => fetchNotifications({ category, unreadOnly }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markNotificationReadApi(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => markAllNotificationsReadApi(category),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const items = data?.items ?? [];
  const unreadCount = data?.unreadCount ?? 0;
  const deferredCount = data?.deferredCount ?? 0;

  return (
    <section className="rounded-2xl border border-[#d7dfd9] bg-white p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-[#24553c]" />
          <h2 className="text-lg font-bold text-[#1c2b23]">صندوق الإشعارات</h2>
          <span className="rounded-full bg-[#e6f0ea] px-2.5 py-0.5 text-xs font-semibold text-[#1e4631]">
            غير مقروء: {unreadCount}
          </span>
        </div>

        <button
          type="button"
          disabled={unreadCount === 0 || markAllMutation.isPending}
          onClick={() => markAllMutation.mutate()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#d7dfd9] px-3 py-1.5 text-xs font-medium text-[#1c2b23] hover:bg-[#f4f7f5] disabled:opacity-50"
        >
          <CheckCheck className="h-4 w-4" />
          <span>تحديد الكل كمقروء</span>
        </button>
      </div>

      {deferredCount > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-[#d7dfd9] bg-[#f4f7f5] px-3 py-2 text-xs text-[#4c5750]">
          <Moon className="h-4 w-4 text-[#24553c]" />
          <span>يوجد {deferredCount} إشعار مؤجّل بسبب ساعات الهدوء وسيتم تسليمه فور انتهائها.</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="تصفية الإشعارات حسب التصنيف"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-xl border border-[#d7dfd9] bg-white px-3 py-1.5 text-sm text-[#1c2b23]"
        >
          <option value="all">جميع التصنيفات</option>
          {NOTIFICATION_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {NOTIFICATION_CATEGORY_LABELS_AR[cat]}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-2 text-xs text-[#4c5750] cursor-pointer">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => setUnreadOnly(e.target.checked)}
            className="rounded border-[#d7dfd9]"
          />
          <span>غير المقروء فقط</span>
        </label>
      </div>

      {isLoading ? (
        <p className="text-sm text-[#4c5750]">جاري تحميل الإشعارات...</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl bg-[#f8faf9] p-4 text-sm text-[#4c5750]">
          لا توجد إشعارات مطابقة حالياً.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {items.map((item) => {
            const isUnread = !item.readAt;
            return (
              <li
                key={item.id}
                className={`rounded-xl border p-3.5 transition ${
                  isUnread ? 'border-[#24553c]/40 bg-[#f4f9f6]' : 'border-[#e4eae6] bg-white'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-[#e6f0ea] px-2 py-0.5 text-[11px] font-medium text-[#1e4631]">
                        {NOTIFICATION_CATEGORY_LABELS_AR[item.category]}
                      </span>
                      <span className="text-xs text-[#647068]">
                        {formatPalestineDateTime(item.deliveredAt ?? item.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-[#1c2b23]">{item.titleAr}</p>
                    <p className="text-sm text-[#4c5750]">{item.bodyAr}</p>
                    <p className="inline-flex items-center gap-1 text-[11px] text-[#647068]">
                      <Lock className="h-3 w-3" />
                      <span>معاينة شاشة القفل: {item.lockScreenBodyAr}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {item.actionPath && (
                      <Link
                        to={item.actionPath}
                        className="rounded-lg border border-[#d7dfd9] px-2.5 py-1 text-xs font-medium text-[#24553c] hover:bg-[#e6f0ea]"
                      >
                        فتح
                      </Link>
                    )}
                    {isUnread && (
                      <button
                        type="button"
                        onClick={() => markReadMutation.mutate(item.id)}
                        className="rounded-lg bg-[#24553c] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1e4631]"
                      >
                        تحديد كمقروء
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
