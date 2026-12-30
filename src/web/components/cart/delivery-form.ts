import { parsePalestinePhone } from '@shared/arabic/normalize';
import type { DeliveryDetailsInput } from '@shared/contracts/shop';
import { OTHER_TOWN } from '@web/components/auth/towns';

export type DeliveryErrors = Partial<Record<keyof DeliveryDetailsInput, string>>;

/** The same limits as the server's schema, checked here so the buyer sees every problem at once. */
export function deliveryErrors({ town, landmark, phone }: DeliveryDetailsInput, requirePhone = false): DeliveryErrors {
  const errors: DeliveryErrors = {};
  if (town.trim().length < 2 || town.trim() === OTHER_TOWN) errors.town = 'اكتب اسم البلدة.';
  if (landmark.trim().length < 5) errors.landmark = 'اكتب الشارع وأقرب معلم.';
  if ((requirePhone && !phone?.trim()) || (phone?.trim() && !parsePalestinePhone(phone))) {
    errors.phone = 'اكتب رقماً فلسطينياً صالحاً، مثل 0591234567.';
  }
  return errors;
}
