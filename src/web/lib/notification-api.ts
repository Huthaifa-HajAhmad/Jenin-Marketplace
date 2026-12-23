import type {
  NotificationCategory,
  NotificationDeliveryStatus,
  NotificationPreferencesData,
} from '@domain/notifications/rules';
import { apiFetch } from '@web/lib/http';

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
  return apiFetch<{
    items: NotificationItemDto[];
    unreadCount: number;
    deferredCount: number;
  }>(`/api/notifications${qs ? `?${qs}` : ''}`);
}

export function markNotificationReadApi(id: string) {
  return apiFetch<{ ok: boolean; readAt: string }>(
    `/api/notifications/${encodeURIComponent(id)}/read`,
    { method: 'POST' },
  );
}

export function markAllNotificationsReadApi(category?: string) {
  return apiFetch<{ updatedCount: number }>('/api/notifications/read-all', {
    method: 'POST',
    body: JSON.stringify(category && category !== 'all' ? { category } : {}),
  });
}

export function fetchNotificationPreferences() {
  return apiFetch<{ preferences: NotificationPreferencesData }>('/api/notifications/preferences');
}

export function updateNotificationPreferencesApi(patch: Partial<NotificationPreferencesData>) {
  return apiFetch<{ preferences: NotificationPreferencesData }>('/api/notifications/preferences', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function fetchSavedSearches() {
  return apiFetch<{ items: SavedSearchDto[] }>('/api/saved-searches');
}

export function createSavedSearchApi(payload: {
  labelAr?: string;
  queryText?: string;
  category?: string;
  area?: string;
  maxPriceAgorot?: number;
}) {
  return apiFetch<{ savedSearch: SavedSearchDto }>('/api/saved-searches', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function checkSavedSearchApi(id: string) {
  return apiFetch<{ newMatchesCount: number; matches: SavedSearchMatchPreviewDto[] }>(
    `/api/saved-searches/${encodeURIComponent(id)}/check`,
    { method: 'POST' },
  );
}

export function toggleSavedSearchApi(id: string, isActive: boolean) {
  return apiFetch<{ savedSearch: SavedSearchDto }>(
    `/api/saved-searches/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify({ isActive }) },
  );
}

export function deleteSavedSearchApi(id: string) {
  return apiFetch<{ ok: boolean }>(`/api/saved-searches/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchFavorites() {
  return apiFetch<{ items: FavoriteItemDto[] }>('/api/favorites');
}

export function fetchFavoriteStatus(listingId: string) {
  return apiFetch<{ isFavorited: boolean }>(
    `/api/favorites/${encodeURIComponent(listingId)}/status`,
  );
}

export function addFavoriteApi(listingId: string) {
  return apiFetch<{ isFavorited: true }>(`/api/favorites/${encodeURIComponent(listingId)}`, {
    method: 'POST',
  });
}

export function removeFavoriteApi(listingId: string) {
  return apiFetch<{ isFavorited: false }>(`/api/favorites/${encodeURIComponent(listingId)}`, {
    method: 'DELETE',
  });
}

export function fetchPushConfig(endpoint?: string) {
  const qs = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : '';
  return apiFetch<{
    enabled: boolean;
    publicKey: string | null;
    subscribedCount: number;
    isCurrentDeviceSubscribed: boolean;
  }>(`/api/notifications/push-config${qs}`);
}

export function subscribePushApi(payload: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}) {
  return apiFetch<{ ok: boolean; id: string }>('/api/notifications/push-subscriptions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function unsubscribePushApi(endpoint: string) {
  return apiFetch<{ removed: boolean }>('/api/notifications/push-subscriptions', {
    method: 'DELETE',
    body: JSON.stringify({ endpoint }),
  });
}
