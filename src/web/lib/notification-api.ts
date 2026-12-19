import type {
  NotificationCategory,
  NotificationDeliveryStatus,
  NotificationPreferencesData,
} from '@domain/notifications/rules';

async function notifApiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `خطأ غير متوقع (${res.status})`);
  }
  return data;
}

export interface NotificationItemDto {
  id: string;
  category: NotificationCategory;
  eventType: string;
  entityType: string;
  entityId: string;
  titleAr: string;
  bodyAr: string;
  lockScreenTitleAr: string;
  lockScreenBodyAr: string;
  actionPath: string | null;
  deliveryStatus: NotificationDeliveryStatus;
  deliverAfterAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface SavedSearchMatchPreviewDto {
  listingId: string;
  titleAr: string;
  priceAgorot: number;
  area: string;
  sizeLabel: string;
  matchedAt: string;
}

export interface SavedSearchDto {
  id: string;
  labelAr: string;
  queryText: string | null;
  category: string | null;
  sellerChannel: 'personal' | 'merchant' | null;
  condition: string | null;
  area: string | null;
  sizeLabel: string | null;
  minPriceAgorot: number | null;
  maxPriceAgorot: number | null;
  inspectedOnly: boolean;
  negotiableOnly: boolean;
  isActive: boolean;
  lastCheckedAt: string;
  createdAt: string;
  newMatchesCount: number;
  recentMatches: SavedSearchMatchPreviewDto[];
}

export interface FavoriteItemDto {
  listingId: string;
  titleAr: string;
  category: string;
  area: string;
  sizeLabel: string;
  currentPriceAgorot: number;
  lastSeenPriceAgorot: number;
  hasPriceDrop: boolean;
  priceDropAgorot: number;
  priceDropPct: number;
  thumbUrl: string | null;
  createdAt: string;
}

export function fetchNotifications(params?: { category?: string; unreadOnly?: boolean }) {
  const sp = new URLSearchParams();
  if (params?.category && params.category !== 'all') sp.set('category', params.category);
  if (params?.unreadOnly) sp.set('unreadOnly', 'true');
  const qs = sp.toString();
  return notifApiFetch<{
    items: NotificationItemDto[];
    unreadCount: number;
    deferredCount: number;
  }>(`/api/notifications${qs ? `?${qs}` : ''}`);
}

export function markNotificationReadApi(id: string) {
  return notifApiFetch<{ ok: boolean; readAt: string }>(
    `/api/notifications/${encodeURIComponent(id)}/read`,
    { method: 'POST' },
  );
}

export function markAllNotificationsReadApi(category?: string) {
  return notifApiFetch<{ updatedCount: number }>('/api/notifications/read-all', {
    method: 'POST',
    body: JSON.stringify(category && category !== 'all' ? { category } : {}),
  });
}

export function fetchNotificationPreferences() {
  return notifApiFetch<{ preferences: NotificationPreferencesData }>('/api/notifications/preferences');
}

export function updateNotificationPreferencesApi(patch: Partial<NotificationPreferencesData>) {
  return notifApiFetch<{ preferences: NotificationPreferencesData }>('/api/notifications/preferences', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function fetchSavedSearches() {
  return notifApiFetch<{ items: SavedSearchDto[] }>('/api/saved-searches');
}

export function createSavedSearchApi(payload: {
  labelAr?: string;
  queryText?: string;
  category?: string;
  area?: string;
  maxPriceAgorot?: number;
}) {
  return notifApiFetch<{ savedSearch: SavedSearchDto }>('/api/saved-searches', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function checkSavedSearchApi(id: string) {
  return notifApiFetch<{ newMatchesCount: number; matches: SavedSearchMatchPreviewDto[] }>(
    `/api/saved-searches/${encodeURIComponent(id)}/check`,
    { method: 'POST' },
  );
}

export function toggleSavedSearchApi(id: string, isActive: boolean) {
  return notifApiFetch<{ savedSearch: SavedSearchDto }>(
    `/api/saved-searches/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify({ isActive }) },
  );
}

export function deleteSavedSearchApi(id: string) {
  return notifApiFetch<{ ok: boolean }>(`/api/saved-searches/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchFavorites() {
  return notifApiFetch<{ items: FavoriteItemDto[] }>('/api/favorites');
}

export function fetchFavoriteStatus(listingId: string) {
  return notifApiFetch<{ isFavorited: boolean }>(
    `/api/favorites/${encodeURIComponent(listingId)}/status`,
  );
}

export function addFavoriteApi(listingId: string) {
  return notifApiFetch<{ isFavorited: true }>(`/api/favorites/${encodeURIComponent(listingId)}`, {
    method: 'POST',
  });
}

export function removeFavoriteApi(listingId: string) {
  return notifApiFetch<{ isFavorited: false }>(`/api/favorites/${encodeURIComponent(listingId)}`, {
    method: 'DELETE',
  });
}
