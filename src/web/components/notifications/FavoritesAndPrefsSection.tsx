import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart, SlidersHorizontal, TrendingDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  formatMinutesToTime,
  parseTimeToMinutes,
  type NotificationPreferencesData,
} from '@domain/notifications/rules';
import { formatShekels } from '@shared/arabic/normalize';
import {
  fetchFavorites,
  fetchNotificationPreferences,
  removeFavoriteApi,
  updateNotificationPreferencesApi,
} from '@web/lib/notification-api';

const PREF_TOGGLES: Array<{ key: keyof NotificationPreferencesData; labelAr: string }> = [
  { key: 'ordersEnabled', labelAr: 'الطلبات والتجهيز والتسليم' },
  { key: 'messagesEnabled', labelAr: 'الرسائل والمحادثات' },
  { key: 'payoutsEnabled', labelAr: 'الدفعات وكشوفات الحساب' },
  { key: 'disputesEnabled', labelAr: 'النزاعات والمرتجعات' },
  { key: 'discoveryEnabled', labelAr: 'البحث المحفوظ وتخفيضات الأسعار' },
  { key: 'donationsEnabled', labelAr: 'التبرعات الخاصة (بخصوصية تامة)' },
];

export function FavoritesAndPrefsSection() {
  const qc = useQueryClient();
  const { data: favData } = useQuery({ queryKey: ['favorites'], queryFn: fetchFavorites });
  const { data: prefData } = useQuery({
    queryKey: ['notification-preferences'],
    queryFn: fetchNotificationPreferences,
  });

  const [form, setForm] = useState<NotificationPreferencesData>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [startStr, setStartStr] = useState('22:00');
  const [endStr, setEndStr] = useState('07:00');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [prefError, setPrefError] = useState<string | null>(null);

  useEffect(() => {
    if (prefData?.preferences) {
      setForm(prefData.preferences);
      setStartStr(formatMinutesToTime(prefData.preferences.quietStartMinutes));
      setEndStr(formatMinutesToTime(prefData.preferences.quietEndMinutes));
    }
  }, [prefData]);

  const removeFavMutation = useMutation({
    mutationFn: (listingId: string) => removeFavoriteApi(listingId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['favorites'] }),
  });

  const savePrefsMutation = useMutation({
    mutationFn: () => {
      const startMin = parseTimeToMinutes(startStr);
      const endMin = parseTimeToMinutes(endStr);
      if (startMin === null || endMin === null) {
        throw new Error('صيغة وقت ساعات الهدوء غير صالحة (استخدم HH:MM).');
      }
      return updateNotificationPreferencesApi({
        ...form,
        quietStartMinutes: startMin,
        quietEndMinutes: endMin,
      });
    },
    onSuccess: () => {
      setPrefError(null);
      setSavedNotice('تم حفظ تفضيلات الإشعارات وساعات الهدوء.');
      qc.invalidateQueries({ queryKey: ['notification-preferences'] });
    },
    onError: (err) => {
      setSavedNotice(null);
      setPrefError((err as Error).message);
    },
  });

  const favorites = favData?.items ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-2xl border border-[#d7dfd9] bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2">
          <Heart className="h-5 w-5 text-[#991b1b]" />
          <h2 className="text-lg font-bold text-[#1c2b23]">المفضلة وتنبيهات انخفاض السعر</h2>
        </div>
        <p className="text-xs text-[#4c5750]">
          إضافة القطعة للمفضلة لا تحجز المخزون، وتنبهك تلقائياً عند انخفاض سعرها.
        </p>

        {favorites.length === 0 ? (
          <p className="text-sm text-[#4c5750]">لا توجد قطع في مفضلتك حالياً.</p>
        ) : (
          <ul className="space-y-2.5">
            {favorites.map((fav) => (
              <li
                key={fav.listingId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e4eae6] p-3"
              >
                <div className="space-y-0.5">
                  <Link
                    to={`/items/${fav.listingId}`}
                    className="text-sm font-semibold text-[#1c2b23] hover:text-[#24553c] hover:underline"
                  >
                    {fav.titleAr}
                  </Link>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#4c5750]">
                    <span>{formatShekels(fav.currentPriceAgorot)}</span>
                    <span>• مقاس {fav.sizeLabel}</span>
                    <span>• {fav.area}</span>
                    {fav.hasPriceDrop && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f0ea] px-2 py-0.5 font-semibold text-[#1e4631]">
                        <TrendingDown className="h-3 w-3" />
                        انخفض {fav.priceDropPct}%
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeFavMutation.mutate(fav.listingId)}
                  className="rounded-lg border border-[#d7dfd9] px-2.5 py-1 text-xs text-[#991b1b] hover:bg-[#fef2f2]"
                >
                  إزالة
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-[#d7dfd9] bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-5 w-5 text-[#24553c]" />
          <h2 className="text-lg font-bold text-[#1c2b23]">تفضيلات الإشعارات وساعات الهدوء</h2>
        </div>

        <div className="space-y-2">
          {PREF_TOGGLES.map(({ key, labelAr }) => (
            <label key={key} className="flex items-center justify-between text-sm text-[#1c2b23]">
              <span>{labelAr}</span>
              <input
                type="checkbox"
                checked={Boolean(form[key])}
                onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.checked }))}
              />
            </label>
          ))}
        </div>

        <div className="rounded-xl border border-[#e4eae6] bg-[#f8faf9] p-3.5 space-y-3">
          <label className="flex items-center justify-between text-sm font-medium text-[#1c2b23]">
            <span>تفعيل ساعات الهدوء (توقيت فلسطين)</span>
            <input
              type="checkbox"
              checked={form.quietHoursEnabled}
              onChange={(e) => setForm((prev) => ({ ...prev, quietHoursEnabled: e.target.checked }))}
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs text-[#4c5750]">
              <span>من الساعة</span>
              <input
                type="time"
                value={startStr}
                onChange={(e) => setStartStr(e.target.value)}
                className="w-full rounded-lg border border-[#d7dfd9] bg-white px-2.5 py-1.5 text-sm text-[#1c2b23]"
              />
            </label>
            <label className="space-y-1 text-xs text-[#4c5750]">
              <span>حتى الساعة</span>
              <input
                type="time"
                value={endStr}
                onChange={(e) => setEndStr(e.target.value)}
                className="w-full rounded-lg border border-[#d7dfd9] bg-white px-2.5 py-1.5 text-sm text-[#1c2b23]"
              />
            </label>
          </div>

          <label className="flex items-center justify-between text-xs text-[#1c2b23]">
            <span>إخفاء أسماء القطع والتفاصيل الحساسة على شاشة القفل (موصى به)</span>
            <input
              type="checkbox"
              checked={form.lockScreenPrivateMode}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, lockScreenPrivateMode: e.target.checked }))
              }
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={savePrefsMutation.isPending}
            onClick={() => savePrefsMutation.mutate()}
            className="rounded-xl bg-[#24553c] px-4 py-2 text-sm font-medium text-white hover:bg-[#1e4631] disabled:opacity-50"
          >
            حفظ التفضيلات
          </button>
          {savedNotice && <span className="text-xs text-[#1e4631]">{savedNotice}</span>}
          {prefError && <span className="text-xs text-[#991b1b]">{prefError}</span>}
        </div>
      </section>
    </div>
  );
}
