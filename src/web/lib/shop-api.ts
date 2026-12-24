import { useQuery } from '@tanstack/react-query';
import type { ShopDetailsInput, ShopResponse } from '@shared/contracts/shop';
import { apiFetch } from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';

export function saveShopDetails(details: ShopDetailsInput) {
  return apiFetch<ShopResponse>('/api/admin/shop', { method: 'PUT', body: JSON.stringify(details) });
}

/** The shop's address, hours and contact numbers. They rarely change, so one answer serves a whole visit. */
export function useShop() {
  const { data } = useQuery({
    queryKey: queryKeys.shop(),
    queryFn: () => apiFetch<ShopResponse>('/api/shop'),
    staleTime: 10 * 60_000,
  });
  return { shop: data?.shop ?? null, contact: data?.contact ?? { phone: null, whatsapp: null }, isLoaded: data !== undefined };
}

/** Opens a WhatsApp chat with this number, with an optional first message already typed. */
export function whatsappLink(phone: string, message?: string): string {
  const text = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${phone.replace(/\D/g, '')}${text}`;
}
