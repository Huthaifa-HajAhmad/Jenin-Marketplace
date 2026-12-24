import { z } from 'zod';
import './zod3-behaviour';
import { parsePalestinePhone } from '../arabic/normalize';

const PHONE_ERROR = 'اكتب رقماً فلسطينياً صالحاً، مثل 0591234567.';

/** An optional phone number. Empty means "none"; anything else is stored in the international form. */
const optionalPhoneSchema = z.string().max(40, PHONE_ERROR).optional().transform((raw, ctx) => {
  if (!raw?.trim()) return null;
  const phone = parsePalestinePhone(raw);
  if (phone) return phone.e164;
  ctx.addIssue({ code: 'custom', message: PHONE_ERROR });
  return z.NEVER;
});

/** Where a paid delivery goes. Only staff ever see it. */
export const deliveryDetailsSchema = z.object({
  town: z.string().trim().min(2, 'اكتب اسم البلدة.').max(40),
  landmark: z.string().trim().min(5, 'اكتب الشارع وأقرب معلم.').max(200),
  /** Someone else to call; without it staff call the buyer's verified number. */
  phone: optionalPhoneSchema,
});

export const submitCheckoutSchema = z.object({ delivery: deliveryDetailsSchema.optional() });

const mapUrlSchema = z.string().trim().max(500).optional().transform((url) => url || null)
  .refine((url) => url === null || (url.startsWith('https://') && URL.canParse(url)), 'رابط الخريطة يجب أن يبدأ بـ https://');

export const shopDetailsSchema = z.object({
  name: z.string().trim().min(2, 'اكتب اسم المحل.').max(60),
  address: z.string().trim().min(5, 'اكتب عنوان المحل.').max(200),
  hours: z.string().trim().min(3, 'اكتب ساعات الدوام.').max(200),
  phone: optionalPhoneSchema,
  whatsapp: optionalPhoneSchema,
  mapUrl: mapUrlSchema,
});

export type DeliveryDetails = z.output<typeof deliveryDetailsSchema>;
export type DeliveryDetailsInput = z.input<typeof deliveryDetailsSchema>;
export type ShopDetails = z.output<typeof shopDetailsSchema>;
export type ShopDetailsInput = z.input<typeof shopDetailsSchema>;

export interface ShopResponse {
  /** Null until the admin fills in the shop's details. */
  shop: ShopDetails | null;
  /** The numbers to show, falling back to the WhatsApp number that confirms sign-ins. */
  contact: { phone: string | null; whatsapp: string | null };
}
