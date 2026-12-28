const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_INDIC_ZERO = 0x06f0;

/**
 * Converts Eastern Arabic (٠-٩) and Persian (۰-۹) digits to ASCII 0-9.
 */
export function normalizeDigits(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      out += String(code - ARABIC_INDIC_ZERO);
    } else if (code >= EXTENDED_ARABIC_INDIC_ZERO && code <= EXTENDED_ARABIC_INDIC_ZERO + 9) {
      out += String(code - EXTENDED_ARABIC_INDIC_ZERO);
    } else {
      out += input[i] ?? '';
    }
  }
  return out;
}

const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const DIRECTIONAL_MARKS_RE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const PHONE_INVISIBLE_RE = /[\u061C\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
const PHONE_SEPARATORS_RE = /[\s\-()./\u2010-\u2015\u2212\uFE63\uFF0D]/g;

/**
 * Normalizes Arabic and Latin text for search indexing and query matching
 * while preserving the original user-facing strings elsewhere.
 */
export function normalizeArabicSearch(input: string): string {
  const digits = normalizeDigits(input).replace(DIRECTIONAL_MARKS_RE, '');
  const folded = digits
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/t[\s-]+shirt/gi, 'tshirt')
    .toLowerCase();

  return folded
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches a listing town against a filter town after Arabic normalization.
 * Matches exact values or sub-areas separated by a space (e.g. "جنين - وسط البلد"),
 * without matching unrelated towns that only share leading letters.
 */
export function matchesArabicTown(listingTown: string, filterTown: string): boolean {
  const filter = normalizeArabicSearch(filterTown);
  if (!filter) return true;
  const target = normalizeArabicSearch(listingTown);
  return target === filter || target.startsWith(`${filter} `);
}

export const ARABIC_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ['بنطلون', 'بنطال', 'سروال'],
  ['جاكيت', 'جاكيتة', 'سترة', 'معطف', 'بليزر'],
  ['حذاء', 'كندرة', 'جزمة', 'شوز', 'بوط'],
  ['تيشيرت', 'تي شيرت', 't-shirt', 'tshirt'],
  ['قميص', 'بلوزة'],
  ['فستان عرس', 'فستان زفاف'],
  ['عباية', 'عباءة', 'جلباب'],
  ['شال', 'حجاب', 'طرحة', 'منديل'],
  ['شنطة', 'حقيبة', 'شنتة'],
  ['تنورة', 'جيبة'],
];

const NORMALIZED_SYNONYM_GROUPS: readonly (readonly string[])[] = ARABIC_SYNONYM_GROUPS.map((group) => {
  const set = new Set<string>();
  for (const term of group) {
    const norm = normalizeArabicSearch(term);
    if (norm) set.add(norm);
  }
  return [...set];
});

const PHRASE_SYNONYMS: readonly { phrase: string; group: readonly string[] }[] = NORMALIZED_SYNONYM_GROUPS.flatMap(
  (group) =>
    group
      .filter((term) => term.includes(' '))
      .map((phrase) => ({ phrase, group })),
).sort((a, b) => b.phrase.length - a.phrase.length);

const TOKEN_SYNONYM_MAP: ReadonlyMap<string, readonly string[]> = (() => {
  const map = new Map<string, Set<string>>();
  for (const group of NORMALIZED_SYNONYM_GROUPS) {
    for (const term of group) {
      if (term.includes(' ')) continue;
      let existing = map.get(term);
      if (!existing) {
        existing = new Set<string>();
        map.set(term, existing);
      }
      for (const candidate of group) {
        existing.add(candidate);
      }
    }
  }
  const frozen = new Map<string, readonly string[]>();
  for (const [k, v] of map.entries()) {
    frozen.set(k, [...v]);
  }
  return frozen;
})();

/**
 * Expands a search string into AND-ed groups of OR-ed normalized synonym variants.
 */
export function expandSearchGroups(rawQuery: string): string[][] {
  let working = normalizeArabicSearch(rawQuery);
  if (!working) return [];

  const groups: string[][] = [];

  for (const entry of PHRASE_SYNONYMS) {
    const padded = ` ${working} `;
    const target = ` ${entry.phrase} `;
    if (padded.includes(target)) {
      groups.push([...entry.group]);
      working = padded.replace(target, ' ').replace(/\s+/g, ' ').trim();
    }
  }

  if (working) {
    for (const token of working.split(' ')) {
      if (!token) continue;
      const expanded = TOKEN_SYNONYM_MAP.get(token);
      groups.push(expanded ? [...expanded] : [token]);
    }
  }

  return groups;
}

export interface ParsedPalestinePhone {
  e164: string;
  prefix: '+970' | '+972';
  nationalNumber: string;
}

/**
 * Parses and normalizes +970 / +972 numbers (and local 05x / 5x inputs),
 * supporting Arabic-Indic/Latin numerals, copy-paste marks, and Unicode hyphens.
 */
export function parsePalestinePhone(rawInput: string): ParsedPalestinePhone | null {
  let cleaned = normalizeDigits(rawInput)
    .replace(PHONE_INVISIBLE_RE, '')
    .replace(/\uFF0B/g, '+')
    .replace(PHONE_SEPARATORS_RE, '')
    .trim();

  if (!cleaned) return null;
  if (cleaned.endsWith('+') && !cleaned.startsWith('+')) {
    cleaned = `+${cleaned.slice(0, -1)}`;
  }

  let prefix: '+970' | '+972' | null = null;
  let rest = '';

  if (cleaned.startsWith('+970')) {
    prefix = '+970';
    rest = cleaned.slice(4);
  } else if (cleaned.startsWith('00970')) {
    prefix = '+970';
    rest = cleaned.slice(5);
  } else if (cleaned.startsWith('970') && cleaned.length >= 12) {
    prefix = '+970';
    rest = cleaned.slice(3);
  } else if (cleaned.startsWith('+972')) {
    prefix = '+972';
    rest = cleaned.slice(4);
  } else if (cleaned.startsWith('00972')) {
    prefix = '+972';
    rest = cleaned.slice(5);
  } else if (cleaned.startsWith('972') && cleaned.length >= 12) {
    prefix = '+972';
    rest = cleaned.slice(3);
  } else if (/^05[69]\d{7}$/.test(cleaned)) {
    prefix = '+970';
    rest = cleaned.slice(1);
  } else if (/^05[01234578]\d{7}$/.test(cleaned)) {
    prefix = '+972';
    rest = cleaned.slice(1);
  } else if (/^5[69]\d{7}$/.test(cleaned)) {
    prefix = '+970';
    rest = cleaned;
  } else if (/^5[01234578]\d{7}$/.test(cleaned)) {
    prefix = '+972';
    rest = cleaned;
  } else {
    return null;
  }

  if (rest.startsWith('0') && rest.length === 10) {
    rest = rest.slice(1);
  }

  if (!/^5\d{8}$/.test(rest)) {
    return null;
  }

  return {
    e164: `${prefix}${rest}`,
    prefix,
    nationalNumber: `0${rest}`,
  };
}

/**
 * Returns equivalent +970 / +972 international formats for any valid Palestinian mobile number
 * (local entry, accounts, and WhatsApp frequently differ on the country prefix).
 */
export function palestinePhoneVariants(rawInput: string): string[] {
  const parsed = parsePalestinePhone(rawInput);
  if (!parsed) return [];
  const rest = parsed.nationalNumber.slice(1);
  const alt = parsed.prefix === '+970' ? `+972${rest}` : `+970${rest}`;
  return [parsed.e164, alt];
}

export function isSamePalestinePhone(a: string, b: string): boolean {
  const va = palestinePhoneVariants(a);
  const vb = new Set(palestinePhoneVariants(b));
  return va.some((v) => vb.has(v));
}

/**
 * Parses a decimal shekel price (e.g. "161.50" or "١٧٠") into integer agorot.
 */
export function parseShekelsToAgorot(rawInput: string | number): number | null {
  if (typeof rawInput === 'number') {
    if (!Number.isFinite(rawInput) || rawInput < 0) return null;
    const scaled = rawInput * 100;
    const rounded = Math.round(scaled);
    if (!Number.isSafeInteger(rounded) || Math.abs(scaled - rounded) > 1e-6) return null;
    return rounded;
  }

  const normalized = normalizeDigits(rawInput)
    .replace(DIRECTIONAL_MARKS_RE, '')
    .trim()
    .replace(/^(?:₪|شيكل)\s*|\s*(?:₪|شيكل)$/g, '')
    .replace(/٫/g, '.')
    .trim();

  if (!/^(?:\d+|\d{1,3}([,٬])\d{3}(?:\1\d{3})*)(?:\.\d{1,2})?$/.test(normalized)) {
    return null;
  }

  const [wholePart = '0', fracPart = ''] = normalized.replace(/[,٬]/g, '').split('.');
  const agorot = Number.parseInt(wholePart, 10) * 100 + Number.parseInt(fracPart.padEnd(2, '0'), 10);
  return Number.isSafeInteger(agorot) ? agorot : null;
}

/**
 * Parses a positive decimal measurement (supporting Eastern Arabic digits and ٫ separator),
 * rejecting trailing junk, zero, negative values, or empty strings.
 */
export function parsePositiveArabicDecimal(rawInput: string): number | null {
  const normalized = normalizeDigits(rawInput)
    .replace(DIRECTIONAL_MARKS_RE, '')
    .replace(/٫/g, '.')
    .trim();
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/**
 * Formats integer agorot into shekels (e.g. 16150 -> "₪161.50").
 */
export function formatShekels(agorot: number, options?: { alwaysDecimals?: boolean }): string {
  const safe = Math.trunc(agorot);
  const sign = safe < 0 ? '−' : '';
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const cents = abs % 100;
  if (cents === 0 && !options?.alwaysDecimals) {
    return `${sign}₪${whole}`;
  }
  return `${sign}₪${whole}.${String(cents).padStart(2, '0')}`;
}
