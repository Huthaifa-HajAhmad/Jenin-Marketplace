import type { QueryClient } from '@tanstack/react-query';

/**
 * Typed React Query keys. Each key starts with the same name the pages already
 * use (for example 'cart'), so invalidating ['cart'] also refreshes ['cart', userId].
 * Keys for per-user member data include the signed-in user's id; auth/admin keys
 * (`me`, `admin*`, `payment*`) are cleared on sign-out by `useEndSession`.
 */
type UserId = string | null;

export const queryKeys = {
  me: () => ['me'] as const,
  shop: () => ['shop'] as const,
  navCounts: (userId: UserId) => ['nav-counts', userId] as const,

  listings: (filters: Record<string, unknown> = {}) => ['listings', filters] as const,
  listing: (id: string) => ['listing', id] as const,
  myListings: (userId: UserId) => ['my-listings', userId] as const,
  favorites: (userId: UserId) => ['favorites', userId] as const,
  favoriteStatus: (userId: UserId, listingId: string) => ['favorite-status', userId, listingId] as const,
  threads: (userId: UserId, listingId?: string) => ['threads', userId, listingId ?? null] as const,
  threadMessages: (userId: UserId, threadId: string) => ['thread-messages', userId, threadId] as const,
  myOffers: (userId: UserId) => ['my-offers', userId] as const,

  cart: (userId: UserId) => ['cart', userId] as const,
  buyerOrders: (userId: UserId) => ['buyer-orders', userId] as const,
  sellerOrders: (userId: UserId) => ['seller-orders', userId] as const,
  buyerInspections: (userId: UserId) => ['buyer-inspections', userId] as const,
  sellerInspections: (userId: UserId) => ['seller-inspections', userId] as const,
  consolidationGroup: (userId: UserId, groupId: string) => ['consolidation-group', userId, groupId] as const,
  sellerStatement: (userId: UserId) => ['seller-statement', userId] as const,

  notifications: (userId: UserId, filters: Record<string, unknown> = {}) => ['notifications', userId, filters] as const,
  notificationPreferences: (userId: UserId) => ['notification-preferences', userId] as const,
  savedSearches: (userId: UserId) => ['saved-searches', userId] as const,

  donationListings: (userId: UserId, filters: Record<string, unknown> = {}) =>
    ['donations-listings', userId, filters] as const,
  donationListingDetail: (userId: UserId, listingId: string) => ['donations-listing-detail', userId, listingId] as const,
  donationsMine: (userId: UserId) => ['donations-mine', userId] as const,

  disputesMine: (userId: UserId, status?: string) => ['disputes-mine', userId, status ?? null] as const,
  disputesStaff: (userId: UserId, status?: string) => ['disputes-staff', userId, status ?? null] as const,
  disputeDetail: (userId: UserId, disputeId: string) => ['dispute-detail', userId, disputeId] as const,
  disputeAccessibleOrders: (userId: UserId, linkedOrderId: string | null) =>
    ['dispute-accessible-orders', userId, linkedOrderId] as const,

  reviewsMine: (userId: UserId) => ['reviews-mine', userId] as const,
  sellerReviews: (sellerId: string, channel?: 'personal' | 'merchant') =>
    ['seller-reviews', sellerId, channel ?? null] as const,
  privateBuyerFeedback: (userId: UserId, buyerId: string) => ['private-buyer-feedback', userId, buyerId] as const,

  staffReports: (userId: UserId, from = '', to = '') => ['staff-reports', userId, from, to] as const,
  ownerHours: (userId: UserId, from = '', to = '') => ['owner-hours', userId, from, to] as const,

  adminListings: (status: string) => ['admin-listings', status] as const,
  adminMerchants: () => ['admin-merchants'] as const,
  adminReports: () => ['admin-reports'] as const,
  adminOrders: (userId: UserId, state: 'open' | 'finished') => ['admin-orders', userId, state] as const,
  adminCourierCash: () => ['admin-courier-cash'] as const,
  adminInspections: () => ['admin-inspections'] as const,
  adminSettlements: () => ['admin-settlements'] as const,
  adminPhoneRequests: () => ['admin-phone-requests'] as const,
  adminPhoneConfirmations: () => ['admin-phone-confirmations'] as const,
  adminInvitations: () => ['admin-invitations'] as const,
  adminAdmins: () => ['admin-admins'] as const,
  adminSystemStatus: () => ['admin-system-status'] as const,
  adminReviewChallenges: () => ['admin-review-challenges'] as const,
  adminBuyerSearch: (query: string) => ['admin-buyer-search', query] as const,
  paymentReview: () => ['payment-review'] as const,
  paymentHistory: () => ['payment-history'] as const,
};

/** Refreshes every cached query whose key starts with one of these names. */
function invalidateRoots(client: QueryClient, roots: readonly string[]): Promise<void> {
  return Promise.all(roots.map((root) => client.invalidateQueries({ queryKey: [root] }))).then(() => undefined);
}

export function invalidateAfterOrderMutation(client: QueryClient): Promise<void> {
  return invalidateRoots(client, [
    'cart', 'buyer-orders', 'seller-orders', 'buyer-inspections', 'seller-inspections',
    'consolidation-group', 'seller-statement', 'listings', 'listing', 'my-listings', 'nav-counts',
    'admin-orders', 'admin-courier-cash', 'admin-inspections', 'payment-review',
  ]);
}

export function invalidateAfterDisputeMutation(client: QueryClient): Promise<void> {
  return invalidateRoots(client, [
    'disputes-mine', 'disputes-staff', 'dispute-detail', 'dispute-accessible-orders',
    'buyer-orders', 'seller-orders', 'seller-statement', 'admin-orders', 'nav-counts',
  ]);
}

export function invalidateAfterAdminMutation(client: QueryClient): Promise<void> {
  return invalidateRoots(client, [
    'me', 'admin-listings', 'admin-merchants', 'admin-reports', 'admin-orders', 'admin-inspections',
    'admin-courier-cash', 'admin-donation-deliveries',
    'admin-settlements', 'admin-phone-requests', 'admin-phone-confirmations', 'admin-invitations', 'admin-admins', 'admin-system-status',
    'admin-review-challenges', 'payment-review', 'payment-history', 'staff-reports', 'nav-counts',
  ]);
}

export function invalidateAfterListingMutation(client: QueryClient): Promise<void> {
  return invalidateRoots(client, ['listings', 'listing', 'my-listings', 'favorites', 'admin-listings', 'nav-counts']);
}
