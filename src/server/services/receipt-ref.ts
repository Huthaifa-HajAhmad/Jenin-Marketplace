import { normalizeDigits } from '../../shared/arabic/normalize';

const INVISIBLE_MARKS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const STAFF_RECEIPT_RE = /^(cash|bank):\S.{0,74}$/u;

export type PaymentChannel = 'cash' | 'bank';

/**
 * Strips invisible bidi/zero-width marks, converts Arabic/Persian digits to ASCII,
 * trims outer whitespace, and collapses internal whitespace runs.
 */
export function normalizeReceiptRef(raw: string): string {
  const cleaned = normalizeDigits(raw)
    .replace(INVISIBLE_MARKS_RE, '')
    .trim()
    .replace(/\s+/g, ' ');
  const sep = cleaned.indexOf(':');
  if (sep > 0) {
    const prefix = cleaned.slice(0, sep).trim().toLowerCase();
    const rest = cleaned.slice(sep + 1).trim();
    if (prefix === 'cash' || prefix === 'bank') {
      return `${prefix}:${rest}`;
    }
  }
  return cleaned;
}

/**
 * Case-folded, whitespace-stripped canonical key used for duplicate receipt detection across tables.
 */
export function canonicalReceiptKey(raw: string): string {
  return normalizeReceiptRef(raw).replace(/\s+/g, '').toLowerCase();
}

export function isValidStaffReceiptRef(raw: string | undefined): raw is string {
  if (!raw) return false;
  return STAFF_RECEIPT_RE.test(normalizeReceiptRef(raw));
}

export function detectPaymentChannel(raw: string | undefined): PaymentChannel | null {
  if (!raw) return null;
  const normalized = normalizeReceiptRef(raw);
  if (normalized.startsWith('cash:')) return 'cash';
  if (normalized.startsWith('bank:')) return 'bank';
  return null;
}

/**
 * Deterministic JSON serialization with recursively sorted object keys
 * so equivalent idempotent requests hash identically regardless of key order.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const entries: string[] = [];
  for (const key of keys) {
    if (record[key] === undefined) continue;
    entries.push(`${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  }
  return `{${entries.join(',')}}`;
}
