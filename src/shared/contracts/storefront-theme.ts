import { z } from 'zod';
import './zod3-behaviour';

export const storefrontThemeSchema = z.enum(
  ['olive', 'burgundy', 'indigo', 'mocha', 'obsidian'],
  'اختر لوناً من القائمة.',
);

export type StorefrontTheme = z.infer<typeof storefrontThemeSchema>;

/** The colors everyone sees until an admin chooses others. */
export const DEFAULT_STOREFRONT_THEME: StorefrontTheme = 'olive';

export const updateStorefrontThemeSchema = z.object(
  { theme: storefrontThemeSchema },
  'اختر لوناً من القائمة.',
);
