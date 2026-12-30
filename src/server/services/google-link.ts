import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { sha256Hex } from './phone-requests';

export const PENDING_GOOGLE_COOKIE = 'jenin_google_link';
export const PENDING_GOOGLE_TTL_MS = 30 * 60 * 1000;

export type GoogleLinkOutcome = 'none' | 'defer' | 'linked' | 'conflict' | 'admin_not_allowed';
export type PendingGoogleMode = 'link' | 'signup';

export type PendingGoogleUser = {
  id: string;
  role: 'user' | 'staff' | 'admin';
  phoneVerified: boolean;
  isAdultConfirmed: boolean;
};

export function pendingGoogleConfirmationId(tokenHash: string, subject: string): string {
  return sha256Hex(`confirm:${tokenHash}:${subject}`).slice(0, 32);
}

export function createPendingGoogleLink(
  sqlite: Database.Database,
  input: { subject: string; label: string | null; suggestedName?: string | null; mode?: PendingGoogleMode },
  now: Date,
): { rawToken: string; expiresAt: string; confirmationId: string } {
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + PENDING_GOOGLE_TTL_MS).toISOString();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256Hex(rawToken);
  const suggestedName = input.suggestedName ?? null;
  const mode: PendingGoogleMode = input.mode ?? 'link';
  sqlite.transaction(() => {
    sqlite.prepare('DELETE FROM pending_google_links WHERE expires_at <= ?').run(nowIso);
    sqlite.prepare('DELETE FROM pending_google_links WHERE subject = ?').run(input.subject);
    sqlite.prepare(
      'INSERT INTO pending_google_links (token_hash, subject, label, suggested_name, mode, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(tokenHash, input.subject, input.label, suggestedName, mode, expiresAt, nowIso);
  }).immediate();
  return { rawToken, expiresAt, confirmationId: pendingGoogleConfirmationId(tokenHash, input.subject) };
}

export function readPendingGoogleRecord(
  sqlite: Database.Database,
  rawToken: string | undefined,
  now: Date,
): {
  tokenHash: string;
  subject: string;
  label: string | null;
  suggestedName: string | null;
  mode: PendingGoogleMode;
  expiresAt: string;
} | null {
  if (!rawToken) return null;
  const tokenHash = sha256Hex(rawToken);
  const nowIso = now.toISOString();
  const row = sqlite.prepare<
    [string, string],
    { subject: string; label: string | null; suggestedName: string | null; mode: string; expiresAt: string }
  >(
    'SELECT subject, label, suggested_name AS suggestedName, mode, expires_at AS expiresAt FROM pending_google_links WHERE token_hash = ? AND expires_at > ?',
  ).get(tokenHash, nowIso);
  if (!row) {
    sqlite.prepare('DELETE FROM pending_google_links WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return {
    tokenHash,
    subject: row.subject,
    label: row.label,
    suggestedName: row.suggestedName,
    mode: row.mode === 'signup' ? 'signup' : 'link',
    expiresAt: row.expiresAt,
  };
}

export function readPendingGoogleLink(
  sqlite: Database.Database,
  rawToken: string | undefined,
  now: Date,
): { label: string | null; suggestedName: string | null; mode: PendingGoogleMode; expiresAt: string; confirmationId: string } | null {
  const row = readPendingGoogleRecord(sqlite, rawToken, now);
  if (!row) return null;
  return {
    label: row.label,
    suggestedName: row.suggestedName,
    mode: row.mode,
    expiresAt: row.expiresAt,
    confirmationId: pendingGoogleConfirmationId(row.tokenHash, row.subject),
  };
}

export function upgradePendingGoogleToSignup(
  sqlite: Database.Database,
  rawToken: string | undefined,
  now: Date,
): boolean {
  if (!rawToken) return false;
  const changed = sqlite.prepare(
    "UPDATE pending_google_links SET mode = 'signup' WHERE token_hash = ? AND expires_at > ? AND mode = 'link'",
  ).run(sha256Hex(rawToken), now.toISOString()).changes;
  return changed > 0;
}

export function deletePendingGoogleLink(sqlite: Database.Database, rawToken: string | undefined): void {
  if (!rawToken) return;
  sqlite.prepare('DELETE FROM pending_google_links WHERE token_hash = ?').run(sha256Hex(rawToken));
}

export function consumeAndApplyPendingGoogleLink(
  sqlite: Database.Database,
  rawToken: string | undefined,
  user: PendingGoogleUser,
  isInviteOnly: boolean,
  now: Date,
  options?: { expectedConfirmationId?: string },
): GoogleLinkOutcome {
  if (!rawToken) return 'none';
  const tokenHash = sha256Hex(rawToken);
  const nowIso = now.toISOString();
  const tx = sqlite.transaction((): GoogleLinkOutcome => {
    const row = sqlite.prepare<[string, string], { subject: string }>(
      'SELECT subject FROM pending_google_links WHERE token_hash = ? AND expires_at > ?',
    ).get(tokenHash, nowIso);
    if (!row) {
      sqlite.prepare('DELETE FROM pending_google_links WHERE token_hash = ?').run(tokenHash);
      return 'none';
    }
    const actualConfirmationId = pendingGoogleConfirmationId(tokenHash, row.subject);
    if (options?.expectedConfirmationId !== undefined && actualConfirmationId !== options.expectedConfirmationId) {
      sqlite.prepare('DELETE FROM pending_google_links WHERE token_hash = ?').run(tokenHash);
      return 'none';
    }
    if (user.role !== 'user' && !options?.expectedConfirmationId) {
      sqlite.prepare('DELETE FROM pending_google_links WHERE token_hash = ?').run(tokenHash);
      return 'none';
    }
    if (!user.isAdultConfirmed) {
      return 'defer';
    }
    sqlite.prepare('DELETE FROM pending_google_links WHERE token_hash = ?').run(tokenHash);
    const eligible = user.phoneVerified && user.isAdultConfirmed && (
      !isInviteOnly || Boolean(sqlite.prepare(
        'SELECT 1 FROM pilot_invitations WHERE user_id = ? AND revoked_at IS NULL',
      ).get(user.id))
    );
    if (!eligible) return 'none';
    sqlite.prepare('INSERT INTO google_accounts(subject, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING')
      .run(row.subject, user.id);
    const linked = sqlite.prepare<[string], string>('SELECT user_id FROM google_accounts WHERE subject = ?')
      .pluck().get(row.subject);
    return linked === user.id ? 'linked' : 'conflict';
  });
  return tx.immediate();
}
