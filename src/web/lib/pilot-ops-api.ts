import type {
  AdminInvitationRow,
  AdminInvitationsResponse,
  AdminSystemStatus,
  NavCountsResponse,
} from '@shared/contracts/api';
import { apiDownload, apiFetch } from '@web/lib/http';

export type { AdminInvitationRow, AdminInvitationsResponse, AdminSystemStatus, NavCountsResponse };
export type AdminInvitationDto = AdminInvitationRow;
export type AdminSystemStatusDto = AdminSystemStatus;

export interface NavCountsDto {
  cart: number;
  orders: number;
  notifications: number;
  messages: number;
  /** Open disputes waiting for staff; always 0 for ordinary users. */
  disputes?: number;
  /** Items waiting for staff; always 0 for ordinary users. */
  admin: number;
  adminQueues: NavCountsResponse['admin'];
}

export async function fetchNavCounts(): Promise<NavCountsDto> {
  const res = await apiFetch<NavCountsResponse>('/api/nav-counts');
  return {
    cart: res.cartItems ?? 0,
    orders: res.buyerActionable ?? 0,
    notifications: res.unreadNotifications ?? 0,
    messages: res.unreadMessages ?? 0,
    disputes: res.admin?.openDisputes ?? 0,
    admin: res.admin?.totalActionable ?? 0,
    adminQueues: res.admin ?? null,
  };
}

export function fetchAdminInvitations() {
  return apiFetch<AdminInvitationsResponse>('/api/admin/invitations');
}

export function updateAdminInviteMode(inviteOnly: boolean) {
  return apiFetch<{ inviteOnly: boolean }>('/api/admin/invitations/mode', {
    method: 'PUT',
    body: JSON.stringify({ inviteOnly }),
  });
}

export function updateAdminDeliveryFee(parcelDeliveryFeeAgorot: number) {
  return apiFetch<{ parcelDeliveryFeeAgorot: number }>('/api/admin/settings/delivery-fee', {
    method: 'PUT',
    body: JSON.stringify({ parcelDeliveryFeeAgorot }),
  });
}

export function revokeInvitationById(invitationId: string) {
  return apiFetch<{ ok?: boolean; revoked?: number }>(
    `/api/admin/invitations/${encodeURIComponent(invitationId)}/revoke`,
    { method: 'POST' },
  );
}

export function fetchAdminSystemStatus() {
  return apiFetch<AdminSystemStatus>('/api/admin/system-status');
}

/** Downloads a fresh database backup and hands it to the browser's save dialog. */
export async function downloadAdminBackup(): Promise<void> {
  const { blob, fileName } = await apiDownload('/api/admin/backup');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName ?? `jenin-marketplace-${new Date().toISOString().slice(0, 10)}.tar.gz`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
