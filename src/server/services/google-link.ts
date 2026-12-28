import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { sha256Hex } from './phone-requests';

export const PENDING_GOOGLE_COOKIE = 'jenin_google_link';
export const PENDING_GOOGLE_TTL_MS = 30 * 60 * 1000;

export type GoogleLinkOutcome = 'none' | 'defer' | 'linked' | 'conflict' | 'admin_not_allowed';

export type PendingGoogleUser = {
  id: string;
  role: 'user' | 'staff' | 'admin';
  phoneVerified: boolean;
  isAdultConfirmed: boolean;
};

export function createPendingGoogleLink(
  sqlite: Database.Database,
  input: { subject: string; label: string | null },
  now: Date,
): { rawToken: string; expiresAt: string } {
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + PENDING_GOOGLE_TTL_MS).toISOString();
  const rawToken = crypto.randomBytes(32).toString('hex');
  sqlite.transaction(() => {
    sqlite.prepare('DELETE FROM pending_google_links WHERE expires_at <= ?').run(nowIso);
    sqlite.prepare('DELETE FROM pending_google_links WHERE subject = ?').run(input.subject);
    sqlite.prepare(
      'INSERT INTO pending_google_links (token_hash, subject, label, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(sha256Hex(rawToken), input.subject, input.label, expiresAt, nowIso);
  }).immediate();
  return { rawToken, expiresAt };
}

export function readPendingGoogleLink(
  sqlite: Database.Database,
  rawToken: string | undefined,
  now: Date,
): { label: string | null; expiresAt: string } | null {
  if (!rawToken) return null;
  const tokenHash = sha256Hex(rawToken);
  const nowIso = now.toISOString();
  const row = sqlite.prepare<[string, string], { label: string | null; expiresAt: string }>(
    'SELECT label, expires_at AS expiresAt FROM pending_google_links WHERE token_hash = ? AND expires_at > ?',
  ).get(tokenHash, nowIso);
  if (!row) {
    sqlite.prepare('DELETE FROM pending_google_links WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return row;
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
    if (user.role === 'user' && !user.isAdultConfirmed) {
      return 'defer';
    }
    sqlite.prepare('DELETE FROM pending_google_links WHERE token_hash = ?').run(tokenHash);
    if (user.role !== 'user') return 'admin_not_allowed';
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
