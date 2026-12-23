import { apiFetch, clearInviteToken } from '@web/lib/http';

export interface AuthUser {
  id: string;
  aliasName: string;
  area: string;
  role: 'user' | 'staff' | 'admin';
  phoneMasked: string;
  phoneVerified: boolean;
  isAdultConfirmed: boolean;
  isApprovedMerchant: boolean;
  merchantApplicationStatus: 'none' | 'pending' | 'approved' | 'rejected';
  shopName: string | null;
  isFlagged: boolean;
}

export type PilotPaymentsMode = 'cash_only' | 'cash_and_bank' | 'rehearsal';

export function fetchMe() {
  return apiFetch<{
    user: AuthUser | null;
    staffReceipts?: boolean;
    pilotPayments?: PilotPaymentsMode;
    inviteOnly?: boolean;
    staffWhatsapp?: string;
  }>('/api/auth/me');
}

export function requestOtp(phone: string) {
  return apiFetch<{
    phoneE164: string;
    maskedDestination?: string;
    reference?: string;
    staffWhatsapp?: string;
    bootstrapAvailable?: boolean;
    whatsappAutoVerify?: boolean;
    provider?: string;
    expiresAt: string;
    devCode?: string;
  }>('/api/auth/request-otp', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  });
}

export function bootstrapConfirmOtp(payload: { reference: string; token: string }) {
  return apiFetch<{ ok: boolean }>('/api/auth/bootstrap-confirm', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** Signs in with the one-time code. The invitation is used up afterwards, so it is forgotten. */
export async function verifyOtp(payload: {
  phone: string;
  code: string;
  aliasName?: string;
  area?: string;
  isAdultConfirmed?: boolean;
}) {
  const result = await apiFetch<{
    user: AuthUser;
    staffReceipts?: boolean;
    pilotPayments?: PilotPaymentsMode;
    inviteOnly?: boolean;
    staffWhatsapp?: string;
  }>('/api/auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  clearInviteToken();
  return result;
}

/** Saves the onboarding's "tell us about yourself" step for the signed-in visitor. */
export function saveProfile(payload: { aliasName: string; area: string; isAdultConfirmed: true }) {
  return apiFetch<{ user: AuthUser }>('/api/auth/profile', { method: 'POST', body: JSON.stringify(payload) });
}

/** Updates a verified account's public name and town after onboarding. */
export function updateProfile(payload: { aliasName: string; area: string }) {
  return apiFetch<{ user: AuthUser }>('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) });
}

export function deleteAccount() {
  return apiFetch<{ ok: boolean }>('/api/auth/account', { method: 'DELETE', body: JSON.stringify({ confirm: true }) });
}

/** `pushEndpoint` is this device's push address, so the server stops sending to it. */
export function logout(pushEndpoint?: string) {
  return apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: JSON.stringify({ pushEndpoint }) });
}

export function submitMerchantApplication(payload: {
  shopName: string;
  area: string;
  proofNote: string;
}) {
  return apiFetch<{ status: string }>('/api/auth/merchant-application', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
