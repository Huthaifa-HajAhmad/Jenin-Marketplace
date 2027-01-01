import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { checkoutSessions } from './schema-commerce';
import type { StorefrontTheme } from '../../shared/contracts/storefront-theme';
import { users } from './schema-core';

/** The shop's public details. There is one shop, so the table holds one row, always with id 1. */
export const shopDetails = sqliteTable('shop_details', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  address: text('address').notNull(),
  hours: text('hours').notNull(),
  phone: text('phone'),
  whatsapp: text('whatsapp'),
  mapUrl: text('map_url'),
  updatedById: text('updated_by_id').notNull().references(() => users.id),
  updatedAt: text('updated_at').notNull(),
});

/**
 * Where a paid delivery goes. It is kept apart from `orders` on purpose: seller and buyer
 * screens read whole order rows, so an address stored there could reach a seller by mistake.
 */
export const deliveryDetails = sqliteTable('delivery_details', {
  checkoutSessionId: text('checkout_session_id').primaryKey().references(() => checkoutSessions.id, { onDelete: 'cascade' }),
  town: text('town').notNull(),
  landmark: text('landmark').notNull(),
  phone: text('phone'),
  createdAt: text('created_at').notNull(),
});

/** Single-row runtime settings controlled by admins without restarting the server. */
export const appSettings = sqliteTable('app_settings', {
  id: integer('id').primaryKey(),
  inviteOnly: integer('invite_only', { mode: 'boolean' }),
  parcelDeliveryFeeAgorot: integer('parcel_delivery_fee_agorot'),
  theme: text('theme').$type<StorefrontTheme>(),
  updatedById: text('updated_by_id').references(() => users.id),
  updatedAt: text('updated_at'),
});
