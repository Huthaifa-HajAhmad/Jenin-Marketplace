import { z } from 'zod';
import './zod3-behaviour';

/** Fields a signed-in account can edit at any time after onboarding. */
export const updateProfileSchema = z.object({
  aliasName: z.string().trim().min(2, 'اكتب اسماً من حرفين على الأقل').max(40),
  area: z.string().trim().min(2, 'اختر البلدة').max(40).refine((v) => v !== 'أخرى', 'اكتب اسم بلدتك الفعلي'),
});

/** The onboarding's "tell us about yourself" step, sent once the visitor has signed in. */
export const profileSchema = updateProfileSchema.extend({
  isAdultConfirmed: z.literal(true, { error: 'التسجيل متاح لمن عمره 18 عاماً فأكثر.' }),
  linkPendingGoogle: z.boolean().optional(),
  linkPendingGoogleConfirmation: z.string().min(1).max(128).optional(),
});

/** Completing a direct Google sign-up in one step; phone is optional and collected at delivery if absent. */
export const googleCompleteSchema = updateProfileSchema.extend({
  phone: z.string().trim().min(6, 'أدخل رقم هاتف صالح').max(64, 'أدخل رقم هاتف صالح').optional(),
  isAdultConfirmed: z.literal(true, { error: 'التسجيل متاح لمن عمره 18 عاماً فأكثر.' }),
});
