import { z } from 'zod';
import './zod3-behaviour';
import { parsePalestinePhone } from '../arabic/normalize';

export const addAdminSchema = z.object({
  name: z.string().trim().min(2, 'اكتب اسماً من حرفين على الأقل.').max(40),
  /** Stored in the international form. */
  phone: z.string().max(40).transform((raw, ctx) => {
    const phone = parsePalestinePhone(raw);
    if (phone) return phone.e164;
    ctx.addIssue({ code: 'custom', message: 'اكتب رقماً فلسطينياً صالحاً، مثل 0591234567.' });
    return z.NEVER;
  }),
}, 'اكتب الاسم ورقم الهاتف.');

export type AddAdminInput = z.input<typeof addAdminSchema>;

export interface AdminMember {
  id: string;
  name: string;
  phoneE164: string;
  isYou: boolean;
  /** The number in the server's settings. The server makes it an admin at every start, so it cannot be removed here. */
  isPrimary: boolean;
  /** False until they choose one at their first sign-in, or after another admin reset it. */
  hasPassword: boolean;
}

export interface AdminsResponse {
  items: AdminMember[];
}
