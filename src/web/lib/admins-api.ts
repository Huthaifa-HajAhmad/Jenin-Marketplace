import type { AddAdminInput, AdminsResponse } from '@shared/contracts/admins';
import { apiFetch } from '@web/lib/http';

export const fetchAdmins = () => apiFetch<AdminsResponse>('/api/admin/admins');

export const addAdmin = (admin: AddAdminInput) =>
  apiFetch<AdminsResponse>('/api/admin/admins', { method: 'POST', body: JSON.stringify(admin) });

export const removeAdmin = (id: string) =>
  apiFetch<AdminsResponse>(`/api/admin/admins/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const resetAdminPassword = (id: string) =>
  apiFetch<AdminsResponse>(`/api/admin/admins/${encodeURIComponent(id)}/password`, { method: 'DELETE' });
