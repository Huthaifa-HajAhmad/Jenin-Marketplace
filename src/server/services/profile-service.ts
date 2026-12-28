import { eq } from 'drizzle-orm';
import { inspectChatMessage } from '../../domain/messaging/contact-filter';
import type { AppDb } from '../db/connection';
import { users } from '../db/schema';

/**
 * The public name and town must not carry a phone number, link or other outside contact,
 * because buyers see them. Returns the Arabic error to show, or null when both are fine.
 */
export function profileTextError({ aliasName, area }: { aliasName?: string; area?: string }): string | null {
  if (aliasName?.trim() && !inspectChatMessage(aliasName).allowed) {
    return 'لا يُسمح بوضع أرقام هاتف أو روابط أو وسائل تواصل خارجي في الاسم المستعار.';
  }
  if (area?.trim() === 'أخرى') {
    return 'اكتب اسم بلدتك الفعلي.';
  }
  if (area?.trim() && !inspectChatMessage(area).allowed) {
    return 'لا يُسمح بوضع أرقام هاتف أو روابط أو وسائل تواصل خارجي في اسم المنطقة.';
  }
  return null;
}

/** Saves the "tell us about yourself" step: public name, town and the 18+ confirmation. */
export function saveProfile(db: AppDb, userId: string, profile: { aliasName: string; area: string }) {
  db.update(users)
    .set({ aliasName: profile.aliasName, area: profile.area, isAdultConfirmed: true })
    .where(eq(users.id, userId))
    .run();
  return db.select().from(users).where(eq(users.id, userId)).get()!;
}

/** Updates a verified account's public name and town after onboarding. */
export function updateProfile(db: AppDb, userId: string, profile: { aliasName: string; area: string }) {
  db.update(users)
    .set({ aliasName: profile.aliasName, area: profile.area })
    .where(eq(users.id, userId))
    .run();
  return db.select().from(users).where(eq(users.id, userId)).get()!;
}
