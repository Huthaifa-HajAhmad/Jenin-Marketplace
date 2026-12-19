import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { orders, users } from './schema';

export const orderReviews = sqliteTable('order_reviews', {
  id: text('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  reviewerId: text('reviewer_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  revieweeId: text('reviewee_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  reviewerRole: text('reviewer_role', {
    enum: ['buyer_to_seller', 'seller_to_buyer'],
  }).notNull(),
  visibility: text('visibility', {
    enum: ['public_seller', 'private_internal'],
  }).notNull(),
  overallRating: integer('overall_rating').notNull(),
  accuracyRating: integer('accuracy_rating'),
  conditionRating: integer('condition_rating'),
  communicationRating: integer('communication_rating'),
  preparationRating: integer('preparation_rating'),
  commentAr: text('comment_ar'),
  buyerReliabilityTag: text('buyer_reliability_tag', {
    enum: [
      'reliable_pickup',
      'punctual_communication',
      'late_pickup',
      'unjustified_refusal',
      'justified_return',
    ],
  }),
  subjectiveNoteAr: text('subjective_note_ar'),
  countsAgainstReliability: integer('counts_against_reliability', { mode: 'boolean' })
    .notNull()
    .default(false),
  windowExpiresAt: text('window_expires_at').notNull(),
  revealedAt: text('revealed_at'),
  moderationStatus: text('moderation_status', {
    enum: ['published', 'redacted', 'removed'],
  })
    .notNull()
    .default('published'),
  moderationNoteAr: text('moderation_note_ar'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const reviewReplies = sqliteTable('review_replies', {
  id: text('id').primaryKey(),
  reviewId: text('review_id')
    .notNull()
    .unique()
    .references(() => orderReviews.id, { onDelete: 'cascade' }),
  sellerId: text('seller_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  bodyAr: text('body_ar').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const reviewChallenges = sqliteTable('review_challenges', {
  id: text('id').primaryKey(),
  reviewId: text('review_id')
    .notNull()
    .unique()
    .references(() => orderReviews.id, { onDelete: 'cascade' }),
  challengerId: text('challenger_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  category: text('category', {
    enum: ['inaccurate_claim', 'contact_info', 'abusive_language', 'retaliatory', 'other'],
  }).notNull(),
  reasonAr: text('reason_ar').notNull(),
  status: text('status', {
    enum: ['open', 'upheld', 'dismissed'],
  })
    .notNull()
    .default('open'),
  resolutionDecision: text('resolution_decision', {
    enum: ['uphold_review', 'hide_review', 'redact_comment'],
  }),
  resolutionNoteAr: text('resolution_note_ar'),
  resolvedById: text('resolved_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
  resolvedAt: text('resolved_at'),
});
