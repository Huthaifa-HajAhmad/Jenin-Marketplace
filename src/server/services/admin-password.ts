import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type Database from 'better-sqlite3';
import { normalizeDigits, palestinePhoneVariants, parsePalestinePhone } from '../../shared/arabic/normalize';
import { MIN_PASSWORD_LENGTH } from '../../shared/contracts/password';
import { endSignIns } from './admins';
import { sha256Hex } from './phone-requests';
import { recordRateLimitHit } from './rate-limit';

const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS_PER_CLIENT = 5;
const MAX_ATTEMPTS_PER_PHONE = 30;

const KEY_BYTES = 32;
/** Makes one guess slow and heavy on memory (about 32 MB), so a stolen database is hard to guess from. */
const SCRYPT: ScryptOptions = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/** The same password gives the same text from every keyboard: Arabic digits count as 0-9. */
const normalizePassword = (password: string) => normalizeDigits(password.normalize('NFKC'));

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(normalizePassword(password), salt, KEY_BYTES, SCRYPT, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/** One-way text for storage. The salt is random, so equal passwords look different. */
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${(await deriveKey(password, salt)).toString('hex')}`;
}

export async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [, salt = '', key = ''] = stored.split('$');
  return timingSafeEqual(await deriveKey(password, Buffer.from(salt, 'hex')), Buffer.from(key, 'hex'));
}

/** Says why this password is too easy to guess, or null when it is fine. */
export function passwordProblem(password: string, phone: string): string | null {
  const text = normalizePassword(password);
  if (text.length < MIN_PASSWORD_LENGTH) return `اختر كلمة سر من ${MIN_PASSWORD_LENGTH} أحرف على الأقل.`;
  if (new Set(text).size < 4) return 'اختر كلمة سر فيها أحرف مختلفة أكثر.';
  const subscriber = parsePalestinePhone(phone)?.nationalNumber.slice(1);
  if (subscriber && text.replace(/\D/g, '').includes(subscriber)) return 'لا تستعمل رقم هاتفك في كلمة السر.';
  return null;
}

/** Counts a try before the password is checked, so tries sent at the same moment all count. */
export function allowPasswordAttempt(sqlite: Database.Database, clientKey: string, phone: string, nowMs: number): boolean {
  const number = parsePalestinePhone(phone)?.nationalNumber ?? '';
  const isAllowed = (bucket: string, limit: number) => recordRateLimitHit(sqlite, bucket, nowMs, ATTEMPT_WINDOW_MS, limit);
  return isAllowed(`password:${clientKey}`, MAX_ATTEMPTS_PER_CLIENT) && isAllowed(`password-phone:${number}`, MAX_ATTEMPTS_PER_PHONE);
}

/** The admin who enters with a password under this number. On an invite-only server their access must still be valid. */
export function findPasswordAdmin(sqlite: Database.Database, phone: string, isInviteOnly: boolean) {
  const variants = palestinePhoneVariants(phone);
  return sqlite.prepare<string[], { id: string; passwordHash: string }>(`
    SELECT id, admin_password_hash AS passwordHash FROM users
    WHERE role = 'admin' AND admin_password_hash IS NOT NULL AND phone_e164 IN (${variants.map(() => '?').join(', ')})
      ${isInviteOnly ? 'AND EXISTS (SELECT 1 FROM pilot_invitations i WHERE i.user_id = users.id AND i.revoked_at IS NULL)' : ''}
  `).get(...variants);
}

/** Which stored password the new one replaces (null: none), and the session token of the device in use. */
type Change = { replaces: string | null; keepSession?: string };

/**
 * Saves the password and signs out every other device. Preparing it takes a moment. With `change`,
 * nothing is saved and the answer is false if the admin was removed or reset in that moment.
 */
export async function setAdminPassword(sqlite: Database.Database, userId: string, password: string, change?: Change): Promise<boolean> {
  const hash = await hashPassword(password);
  return sqlite.transaction(() => {
    const current = sqlite.prepare<[string], string | null>("SELECT admin_password_hash FROM users WHERE id = ? AND role = 'admin'").pluck().get(userId);
    if (current === undefined || (change && change.replaces !== current)) return false;
    sqlite.prepare('UPDATE users SET admin_password_hash = ? WHERE id = ?').run(hash, userId);
    endSignIns(sqlite, userId, change?.keepSession && sha256Hex(change.keepSession));
    return true;
  }).immediate();
}

/** Forgets the password and signs the admin out everywhere. They sign in through WhatsApp once and choose a new one. */
export function resetAdminPassword(sqlite: Database.Database, userId: string): void {
  sqlite.transaction(() => {
    sqlite.prepare('UPDATE users SET admin_password_hash = NULL WHERE id = ?').run(userId);
    endSignIns(sqlite, userId);
  }).immediate();
}
