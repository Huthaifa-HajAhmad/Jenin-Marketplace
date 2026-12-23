import { parsePalestinePhone } from '@shared/arabic/normalize';
import { normalizeDigits } from '@web/lib/formatters';

const REFERENCE_PATTERN = /otp_[A-Za-z0-9_-]+/;
// A phone number: optional "+", then digits that may be separated by spaces, dashes or brackets.
const PHONE_PATTERN = /\+?\d[\d\s()-]{7,}\d/g;

export interface WhatsappFields {
  reference: string | null;
  senderPhone: string | null;
}

/** Finds the `otp_...` reference and the sender's phone number inside a copied WhatsApp message. */
export function extractWhatsappFields(message: string): WhatsappFields {
  const text = normalizeDigits(message);
  const reference = REFERENCE_PATTERN.exec(text)?.[0] ?? null;
  const rest = reference ? text.replace(reference, ' ') : text;
  const phones = (rest.match(PHONE_PATTERN) ?? [])
    .map((match) => match.replace(/[^\d+]/g, ''))
    .filter((phone) => parsePalestinePhone(phone) !== null);
  const senderPhone = phones.find((phone) => phone.startsWith('+')) ?? phones[0] ?? null;
  return { reference, senderPhone };
}
