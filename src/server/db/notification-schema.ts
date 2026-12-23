import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { listings, users } from './schema';

export const favorites = sqliteTable(
  'favorites',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    lastSeenPriceAgorot: integer('last_seen_price_agorot').notNull().default(0),
    createdAt: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.listingId] })],
);

export const savedSearches = sqliteTable('saved_searches', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  labelAr: text('label_ar').notNull(),
  queryText: text('query_text'),
  category: text('category'),
  sellerChannel: text('seller_channel', { enum: ['personal', 'merchant'] }),
  condition: text('condition'),
  area: text('area'),
  sizeLabel: text('size_label'),
  minPriceAgorot: integer('min_price_agorot'),
  maxPriceAgorot: integer('max_price_agorot'),
  inspectedOnly: integer('inspected_only', { mode: 'boolean' }).notNull().default(false),
  negotiableOnly: integer('negotiable_only', { mode: 'boolean' }).notNull().default(false),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  lastCheckedAt: text('last_checked_at').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const savedSearchMatches = sqliteTable('saved_search_matches', {
  id: text('id').primaryKey(),
  savedSearchId: text('saved_search_id')
    .notNull()
    .references(() => savedSearches.id, { onDelete: 'cascade' }),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  matchedAt: text('matched_at').notNull(),
});

export const notificationPreferences = sqliteTable('notification_preferences', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  ordersEnabled: integer('orders_enabled', { mode: 'boolean' }).notNull().default(true),
  messagesEnabled: integer('messages_enabled', { mode: 'boolean' }).notNull().default(true),
  payoutsEnabled: integer('payouts_enabled', { mode: 'boolean' }).notNull().default(true),
  disputesEnabled: integer('disputes_enabled', { mode: 'boolean' }).notNull().default(true),
  discoveryEnabled: integer('discovery_enabled', { mode: 'boolean' }).notNull().default(true),
  donationsEnabled: integer('donations_enabled', { mode: 'boolean' }).notNull().default(true),
  securityEnabled: integer('security_enabled', { mode: 'boolean' }).notNull().default(true),
  quietHoursEnabled: integer('quiet_hours_enabled', { mode: 'boolean' }).notNull().default(false),
  quietStartMinutes: integer('quiet_start_minutes').notNull().default(1320),
  quietEndMinutes: integer('quiet_end_minutes').notNull().default(420),
  lockScreenPrivateMode: integer('lock_screen_private_mode', { mode: 'boolean' })
    .notNull()
    .default(true),
  digestMode: text('digest_mode', { enum: ['instant', 'daily'] })
    .notNull()
    .default('instant'),
  updatedAt: text('updated_at').notNull(),
});

export const notificationEvents = sqliteTable('notification_events', {
  id: text('id').primaryKey(),
  recipientUserId: text('recipient_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  category: text('category', {
    enum: ['orders', 'messages', 'payouts', 'disputes', 'discovery', 'donations', 'security'],
  }).notNull(),
  eventType: text('event_type').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  dedupeKey: text('dedupe_key').unique(),
  titleAr: text('title_ar').notNull(),
  bodyAr: text('body_ar').notNull(),
  lockScreenTitleAr: text('lock_screen_title_ar').notNull(),
  lockScreenBodyAr: text('lock_screen_body_ar').notNull(),
  actionPath: text('action_path'),
  payloadJson: text('payload_json').notNull().default('{}'),
  deliveryStatus: text('delivery_status', {
    enum: ['queued', 'deferred_quiet_hours', 'deferred_digest', 'delivered', 'suppressed'],
  })
    .notNull()
    .default('queued'),
  deliverAfterAt: text('deliver_after_at'),
  deliveredAt: text('delivered_at'),
  readAt: text('read_at'),
  createdAt: text('created_at').notNull(),
});

export const pushSubscriptions = sqliteTable('push_subscriptions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  userAgent: text('user_agent'),
  createdAt: text('created_at').notNull(),
  lastUsedAt: text('last_used_at'),
});
