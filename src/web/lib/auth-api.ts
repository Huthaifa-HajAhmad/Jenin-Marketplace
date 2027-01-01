import type { StorefrontTheme } from '@shared/contracts/storefront-theme';
import type { ChoosePasswordInput } from '@shared/contracts/password';
import { apiFetch, clearInviteToken, type GoogleLinkOutcome, type PendingGoogleState } from '@web/lib/http';

export interface AuthUser {
  id: string;
  aliasName: string;
  area: string;
  role: 'user' | 'staff' | 'admin';
  phoneMasked: string;
  phoneVerified: boolean;
  googleLinked?: boolean;
  accountVerified?: boolean;
  isAdultConfirmed: boolean;
  isApprovedMerchant: boolean;
  merchantApplicationStatus: 'none' | 'pending' | 'approved' | 'rejected';
  merchantDecisionNote?: string | null;
  shopName: string | null;
  isFlagged: boolean;
  /** An admin who has not chosen a password yet and has no Google account linked. */
  needsPassword?: boolean;
  /** Whether an admin account has a password set. */
  hasPassword?: boolean;
}

export type PilotPaymentsMode = 'cash_only' | 'cash_and_bank' | 'rehearsal';

export function fetchMe() {
  return apiFetch<{
    user: AuthUser | null;
    theme?: StorefrontTheme;
    googleClientId?: string;
    pendingGoogle?: PendingGoogleState;
    staffReceipts?: boolean;
    pilotPayments?: PilotPaymentsMode;
    inviteOnly?: boolean;
    inviteStatus?: 'valid' | 'expired' | 'invalid';
    staffWhatsapp?: string;
  }>('/api/auth/me');
}

export function requestOtp(phone: string) {
  return apiFetch<{
    phoneE164: string;
    /** An admin's number. The next step is the password, so nothing else is sent. */
    passwordRequired?: boolean;
    maskedDestination?: string;
    reference?: string;
    staffWhatsapp?: string;
    whatsappAutoVerify?: boolean;
    adminApprovalRequired?: boolean;
    provider?: string;
    expiresAt: string;
    devCode?: string;
  }>('/api/auth/request-otp', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  });
}

/** An admin's sign-in. The answer is the account, as with a one-time code. */
export async function passwordSignIn(payload: { phone: string; password: string; linkPendingGoogleConfirmation?: string }) {
  const result = await apiFetch<Awaited<ReturnType<typeof fetchMe>> & { googleLinkOutcome?: GoogleLinkOutcome }>(
    '/api/auth/password-sign-in',
    { method: 'POST', body: JSON.stringify(payload) },
  );
  clearInviteToken();
  return result;
}

export function cancelPendingGoogleLink() {
  return apiFetch<{ ok: boolean }>('/api/auth/google/pending', { method: 'DELETE' });
}

export function isAccountVerified(
  user: Pick<AuthUser, 'phoneVerified' | 'googleLinked' | 'accountVerified'> | null | undefined,
): boolean {
  return Boolean(user && (user.accountVerified ?? (user.phoneVerified || user.googleLinked)));
}

export function unlinkGoogleAccount() {
  return apiFetch<{ linked: false }>('/api/auth/google/link', { method: 'DELETE' });
}

export async function completeGoogleSignUp(payload: {
  aliasName: string;
  area: string;
  phone?: string;
  isAdultConfirmed: true;
}) {
  const result = await apiFetch<Awaited<ReturnType<typeof fetchMe>>>('/api/auth/google/complete', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  clearInviteToken();
  return result;
}

/** Sets an admin's password. Changing an existing one also needs the current one. */
export function choosePassword(payload: ChoosePasswordInput) {
  return apiFetch<{ ok: boolean }>('/api/auth/password', { method: 'POST', body: JSON.stringify(payload) });
}

/** Signs in with the one-time code. The invitation is used up afterwards, so it is forgotten. */
export async function verifyOtp(payload: {
  phone: string;
  code: string;
  aliasName?: string;
  area?: string;
  isAdultConfirmed?: boolean;
  linkPendingGoogle?: boolean;
  linkPendingGoogleConfirmation?: string;
}) {
  const result = await apiFetch<{
    user: AuthUser;
    googleClientId?: string;
    googleLinkOutcome?: GoogleLinkOutcome;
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
export function saveProfile(payload: {
  aliasName: string;
  area: string;
  isAdultConfirmed: true;
  linkPendingGoogle?: boolean;
  linkPendingGoogleConfirmation?: string;
}) {
  return apiFetch<{ user: AuthUser; googleLinkOutcome?: GoogleLinkOutcome }>('/api/auth/profile', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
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
