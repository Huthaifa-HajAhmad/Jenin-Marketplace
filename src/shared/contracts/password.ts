import { z } from 'zod';
import './zod3-behaviour';

export const MIN_PASSWORD_LENGTH = 10;
/** Only a safety limit, so nobody can make the server work on a huge text. */
export const MAX_PASSWORD_LENGTH = 200;

const typedPassword = z.string().min(1, 'اكتب كلمة السر.').max(MAX_PASSWORD_LENGTH, 'كلمة السر طويلة جداً.');

export const passwordSignInSchema = z.object(
  {
    phone: z.string().max(40),
    password: typedPassword,
    linkPendingGoogleConfirmation: z.string().min(1).max(128).optional(),
  },
  'اكتب كلمة السر.',
);

/** `currentPassword` is needed only when the admin already has one. */
export const choosePasswordSchema = z.object({
  password: typedPassword,
  currentPassword: typedPassword.optional(),
}, 'اكتب كلمة السر.');

export type ChoosePasswordInput = z.input<typeof choosePasswordSchema>;
