import type { ThreadSummary } from '@shared/contracts/api';
import { apiFetch } from '@web/lib/http';

export function sendMessage(
  listingId: string,
  payload: { threadId?: string; kind: 'structured' | 'text'; bodyAr: string },
) {
  return apiFetch<{
    threadId: string;
    message: { id: string; bodyAr: string; createdAt: string };
  }>(`/api/listings/${encodeURIComponent(listingId)}/messages`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchThreads(params: { listingId?: string } = {}) {
  const query = params.listingId ? `?listingId=${encodeURIComponent(params.listingId)}` : '';
  return apiFetch<{ items: ThreadSummary[] }>(`/api/threads${query}`);
}

export function fetchThreadMessages(threadId: string) {
  return apiFetch<{
    thread: { id: string; listingId: string; buyerId: string; sellerId: string };
    messages: Array<{
      id: string;
      senderId: string;
      senderAlias: string;
      kind: string;
      bodyAr: string;
      createdAt: string;
    }>;
  }>(`/api/threads/${encodeURIComponent(threadId)}/messages`);
}

export function markThreadRead(threadId: string) {
  return apiFetch<{ updatedCount: number }>(`/api/threads/${encodeURIComponent(threadId)}/read`, { method: 'POST' });
}

export function createOffer(listingId: string, payload: { variantId: string; offeredPriceAgorot: number }) {
  return apiFetch<{ offer: { id: string; status: string }; noteAr: string }>(
    `/api/listings/${encodeURIComponent(listingId)}/offers`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export interface OfferDto {
  id: string;
  listingId: string;
  listingTitle: string;
  variantId: string;
  sizeLabel: string;
  buyerId: string;
  sellerId: string;
  offeredPriceAgorot: number;
  counterPriceAgorot: number | null;
  agreedPriceAgorot: number | null;
  turn: 'seller' | 'buyer';
  status: 'pending' | 'countered' | 'accepted' | 'rejected' | 'expired';
  expiresAt: string;
  acceptedCheckoutExpiresAt: string | null;
  consumedAt?: string | null;
}

export function fetchOffersMine() {
  return apiFetch<{ items: OfferDto[] }>('/api/offers/mine');
}

export function respondOffer(
  offerId: string,
  payload: { action: 'accept' | 'reject' | 'counter'; counterPriceAgorot?: number },
) {
  return apiFetch<{ offer: OfferDto }>(`/api/offers/${encodeURIComponent(offerId)}/respond`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
