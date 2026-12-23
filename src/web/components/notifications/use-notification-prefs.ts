import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  formatMinutesToTime,
  parseTimeToMinutes,
  type NotificationPreferencesData,
} from '@domain/notifications/rules';
import { formatHebronTimeLabel } from '@web/lib/formatters';
import { fetchNotificationPreferences, updateNotificationPreferencesApi } from '@web/lib/notification-api';
import { queryKeys } from '@web/lib/query-keys';

const HALF_HOUR_STEPS: string[] = Array.from({ length: 48 }, (_, idx) => {
  const h = Math.floor(idx / 2);
  const m = idx % 2 === 0 ? 0 : 30;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
});

/** Every half hour of the day, plus the saved time if it falls between the half hours. */
function buildTimeOptions(currentValue: string): Array<{ value: string; label: string }> {
  const values = HALF_HOUR_STEPS.includes(currentValue)
    ? HALF_HOUR_STEPS
    : [...HALF_HOUR_STEPS, currentValue].sort();
  return values.map((value) => ({
    value,
    label: formatHebronTimeLabel(value),
  }));
}

/** The notification preferences form: loads the saved choices, edits them, and saves them. */
export function useNotificationPrefs(userId: string | null) {
  const qc = useQueryClient();
  const { data: prefData } = useQuery({
    queryKey: queryKeys.notificationPreferences(userId),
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

  const startOptions = useMemo(() => buildTimeOptions(startStr), [startStr]);
  const endOptions = useMemo(() => buildTimeOptions(endStr), [endStr]);

  const save = useMutation({
    mutationFn: () => {
      const startMin = parseTimeToMinutes(startStr);
      const endMin = parseTimeToMinutes(endStr);
      if (startMin === null || endMin === null) {
        throw new Error('صيغة وقت ساعات الهدوء غير صالحة.');
      }
      return updateNotificationPreferencesApi({ ...form, quietStartMinutes: startMin, quietEndMinutes: endMin });
    },
    onSuccess: () => {
      setPrefError(null);
      setSavedNotice('تم حفظ تفضيلات الإشعارات بنجاح.');
      void qc.invalidateQueries({ queryKey: ['notification-preferences'] });
    },
    onError: (err: Error) => {
      setSavedNotice(null);
      setPrefError(err.message);
    },
  });

  return {
    form, setForm, startStr, setStartStr, endStr, setEndStr, startOptions, endOptions,
    savedNotice, prefError, save,
  };
}

export type NotificationPrefs = ReturnType<typeof useNotificationPrefs>;
