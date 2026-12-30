/**
 * The one place where the web app talks to the API over HTTP.
 * Every *-api.ts module calls apiFetch, so error handling, the invitation
 * header and the "server is waking up" message behave the same everywhere.
 */

const WAKE_UP_STATUSES = new Set([502, 503, 504]);
export const WAKE_UP_MESSAGE_AR = 'الخادم يستيقظ الآن، حاول مرة أخرى بعد لحظات.';
const NETWORK_ERROR_MESSAGE_AR = 'تعذّر الاتصال بالخادم. تحقّق من الإنترنت وحاول مرة أخرى.';
const INVITE_STORAGE_KEY = 'jenin_invite_token';
const PENDING_PHONE_STORAGE_KEY = 'jenin_pending_phone';
const PENDING_GOOGLE_STORAGE_KEY = 'jenin:pending-google';
const GOOGLE_LINK_OUTCOME_KEY = 'jenin:google-link-outcome';
const GOOGLE_AUTH_HINT_KEY = 'jenin:google-auth-enabled';

export type GoogleLinkOutcome = 'linked' | 'conflict' | 'admin_not_allowed';

export interface PendingGoogleState {
  label: string | null;
  suggestedName?: string | null;
  mode: 'link' | 'signup';
  expiresAt: string;
  confirmationId?: string;
}

function safeSessionGet(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSessionSet(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') window.sessionStorage.setItem(key, value);
  } catch {
    // Storage may be blocked in restricted in-app browsers.
  }
}

function safeSessionRemove(key: string): void {
  try {
    if (typeof window !== 'undefined') window.sessionStorage.removeItem(key);
  } catch {
    // Ignore blocked storage.
  }
}

export function safeStorageGet(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  } catch {
    // Storage may be blocked in restricted in-app browsers.
  }
}

function safeStorageRemove(key: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.removeItem(key);
  } catch {
    // Ignore blocked storage.
  }
}

function stripInviteHashFromUrl(): void {
  try {
    if (typeof window === 'undefined' || !window.location.hash) return;
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (!params.has('invite')) return;
    params.delete('invite');
    const nextHash = params.toString();
    const nextUrl = `${window.location.pathname}${window.location.search}${nextHash ? `#${nextHash}` : ''}`;
    window.history.replaceState(window.history.state, '', nextUrl);
  } catch {
    // Ignore restricted history APIs.
  }
}

/** An HTTP failure with the details the UI needs to decide what to show or retry. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  /** True when a gateway answered 502/503/504 without our JSON: the server is still starting. */
  readonly isWakeUp: boolean;
  readonly payload: unknown;

  constructor(message: string, options: { status: number; code?: string | null; isWakeUp?: boolean; payload?: unknown }) {
    super(message);
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code ?? null;
    this.isWakeUp = options.isWakeUp ?? false;
    this.payload = options.payload ?? null;
  }
}

export type ApiInit = Omit<RequestInit, 'headers'> & { headers?: Record<string, string> };

/**
 * Invitation links look like https://…/#invite=TOKEN. The hash disappears as soon
 * as the visitor moves to another page, so the token is saved the first time it is seen.
 */
function captureInviteFromHash(): void {
  if (typeof window === 'undefined') return;
  const token = new URLSearchParams(window.location.hash.slice(1)).get('invite');
  if (token) safeStorageSet(INVITE_STORAGE_KEY, token);
}

captureInviteFromHash();
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', captureInviteFromHash);
}

export function readInviteToken(): string | null {
  if (typeof window === 'undefined') return null;
  captureInviteFromHash();
  return safeStorageGet(INVITE_STORAGE_KEY);
}

export function clearInviteToken(): void {
  safeStorageRemove(INVITE_STORAGE_KEY);
  stripInviteHashFromUrl();
}

/**
 * Phone sign-in can send the visitor to WhatsApp and back. Mobile browsers may
 * reload the tab meanwhile, so the step in progress is kept until it expires.
 */
export interface PendingPhoneState {
  phone: string;
  expiresAt: string;
  reference?: string;
  staffWhatsapp?: string;
  maskedDestination?: string;
  whatsappAutoVerify?: boolean;
  adminApprovalRequired?: boolean;
}

export function savePendingPhoneState(state: PendingPhoneState): void {
  safeStorageSet(PENDING_PHONE_STORAGE_KEY, JSON.stringify(state));
}

export function readPendingPhoneState(nowMs = Date.now()): PendingPhoneState | null {
  const raw = safeStorageGet(PENDING_PHONE_STORAGE_KEY);
  if (!raw) return null;
  let state: Partial<PendingPhoneState>;
  try {
    state = JSON.parse(raw) as Partial<PendingPhoneState>;
  } catch {
    clearPendingPhoneState();
    return null;
  }
  if (!state || typeof state.phone !== 'string' || !(Date.parse(state.expiresAt ?? '') > nowMs)) {
    clearPendingPhoneState();
    return null;
  }
  return state as PendingPhoneState;
}

export function clearPendingPhoneState(): void {
  safeStorageRemove(PENDING_PHONE_STORAGE_KEY);
}

export function savePendingGoogleState(state: PendingGoogleState): void {
  safeSessionSet(PENDING_GOOGLE_STORAGE_KEY, JSON.stringify(state));
}

export function readPendingGoogleState(nowMs = Date.now()): PendingGoogleState | null {
  const raw = safeSessionGet(PENDING_GOOGLE_STORAGE_KEY);
  if (!raw) return null;
  let state: Partial<PendingGoogleState>;
  try {
    state = JSON.parse(raw) as Partial<PendingGoogleState>;
  } catch {
    clearPendingGoogleState();
    return null;
  }
  if (!state || typeof state.expiresAt !== 'string' || !(Date.parse(state.expiresAt) > nowMs)) {
    clearPendingGoogleState();
    return null;
  }
  return {
    label: typeof state.label === 'string' ? state.label : null,
    suggestedName: typeof state.suggestedName === 'string' ? state.suggestedName : null,
    mode: state.mode === 'signup' ? 'signup' : 'link',
    expiresAt: state.expiresAt,
    ...(typeof state.confirmationId === 'string' ? { confirmationId: state.confirmationId } : {}),
  };
}

export function clearPendingGoogleState(): void {
  safeSessionRemove(PENDING_GOOGLE_STORAGE_KEY);
}

export function saveGoogleLinkOutcome(outcome: GoogleLinkOutcome): void {
  safeSessionSet(GOOGLE_LINK_OUTCOME_KEY, outcome);
}

export function readGoogleLinkOutcome(): GoogleLinkOutcome | null {
  const value = safeSessionGet(GOOGLE_LINK_OUTCOME_KEY);
  if (value === 'linked' || value === 'conflict' || value === 'admin_not_allowed') return value;
  return null;
}

export function clearGoogleLinkOutcome(): void {
  safeSessionRemove(GOOGLE_LINK_OUTCOME_KEY);
}

export function readGoogleAuthHint(): boolean | null {
  const raw = safeStorageGet(GOOGLE_AUTH_HINT_KEY);
  return raw === '1' ? true : raw === '0' ? false : null;
}

export function hasGoogleAuthHint(): boolean {
  return readGoogleAuthHint() === true;
}

export function saveGoogleAuthHint(enabled: boolean): void {
  safeStorageSet(GOOGLE_AUTH_HINT_KEY, enabled ? '1' : '0');
}

function toApiError(status: number, payload: unknown): ApiError {
  const body = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const serverMessage = typeof body?.error === 'string' ? body.error : null;
  const code = typeof body?.code === 'string' ? body.code : null;
  if (!serverMessage && WAKE_UP_STATUSES.has(status)) {
    return new ApiError(WAKE_UP_MESSAGE_AR, { status, code, isWakeUp: true, payload });
  }
  return new ApiError(serverMessage ?? `خطأ غير متوقع (${status})`, { status, code, payload });
}

/** A 410 that names the invitation link means the saved invitation is no longer valid, so forget it. */
function forgetRejectedInvite(payload: unknown): void {
  const errMsg = payload && typeof payload === 'object' ? (payload as Record<string, unknown>).error : null;
  if (typeof errMsg === 'string' && errMsg.includes('رابط الدعوة')) {
    clearInviteToken();
  }
}

export async function apiFetch<T>(path: string, init: ApiInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...init.headers,
  };
  const invite = readInviteToken();
  if (invite) headers['X-Invitation'] = invite;

  const res = await fetch(path, { credentials: 'include', ...init, headers }).catch((cause: unknown) => {
    throw new ApiError(NETWORK_ERROR_MESSAGE_AR, { status: 0, payload: cause });
  });
  // A gateway error page is HTML, not JSON: treat an unreadable body as "no body".
  const payload: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    if (invite && (res.status === 410 || (res.status === 403 && path === '/api/auth/google/complete'))) {
      forgetRejectedInvite(payload);
    }
    throw toApiError(res.status, payload);
  }
  return payload as T;
}

/** Downloads a binary response (for example a backup file) and returns it with its file name. */
export async function apiDownload(path: string): Promise<{ blob: Blob; fileName: string | null }> {
  const res = await fetch(path, { credentials: 'include' }).catch((cause: unknown) => {
    throw new ApiError(NETWORK_ERROR_MESSAGE_AR, { status: 0, payload: cause });
  });
  if (!res.ok) throw toApiError(res.status, await res.json().catch(() => null));
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const fileName = /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? null;
  return { blob: await res.blob(), fileName };
}

/** True for failures worth retrying automatically: lost connection or a server still starting. */
export function isRetryableError(error: unknown): boolean {
  if (error instanceof ApiError) return error.status === 0 || error.isWakeUp || error.status >= 502;
  return error instanceof TypeError;
}
