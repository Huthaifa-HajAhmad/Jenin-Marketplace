import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { listings, users } from './schema';

export const donationRequests = sqliteTable('donation_requests', {
  id: text('id').primaryKey(),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  donorId: text('donor_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  requesterId: text('requester_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  status: text('status', {
    enum: ['pending', 'selected', 'declined', 'cancelled', 'released', 'completed'],
  })
    .notNull()
    .default('pending'),
  fulfillmentMethod: text('fulfillment_method', {
    enum: ['shop_pickup', 'recipient_paid_delivery'],
  })
    .notNull()
    .default('shop_pickup'),
  deliveryFeeAgorot: integer('delivery_fee_agorot').notNull().default(0),
  deliveryArea: text('delivery_area'),
  noteAr: text('note_ar'),
  donorNoteAr: text('donor_note_ar'),
  handoverNoteAr: text('handover_note_ar'),
  reservedAt: text('reserved_at'),
  completedAt: text('completed_at'),
  closedAt: text('closed_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});
