import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchNotifications, markAllNotificationsReadApi, markNotificationReadApi } from '@web/lib/notification-api';
import { queryKeys } from '@web/lib/query-keys';

/** The inbox: its two filters, the matching notifications, and marking them as read. */
export function useNotificationInbox(userId: string | null) {
  const qc = useQueryClient();
  const [category, setCategory] = useState<string>('all');
  const [readFilter, setReadFilter] = useState<'all' | 'unread'>('all');
  const unreadOnly = readFilter === 'unread';
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.notifications(userId, { category, unreadOnly }),
    queryFn: () => fetchNotifications({ category, unreadOnly }),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['notifications'] });
    void qc.invalidateQueries({ queryKey: ['nav-counts'] });
  };
  const markRead = useMutation({ mutationFn: (id: string) => markNotificationReadApi(id), onSuccess: refresh });
  const markAll = useMutation({ mutationFn: () => markAllNotificationsReadApi(category), onSuccess: refresh });
  return {
    category, setCategory, readFilter, setReadFilter, isLoading, isError, error, refetch, markRead, markAll,
    items: data?.items ?? [],
    unreadCount: data?.unreadCount ?? 0,
    deferredCount: data?.deferredCount ?? 0,
    mutationError: markRead.error ?? markAll.error,
  };
}

export type NotificationInbox = ReturnType<typeof useNotificationInbox>;
