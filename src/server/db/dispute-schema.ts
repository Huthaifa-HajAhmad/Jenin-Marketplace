import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { orders, users } from './schema';

export const disputeCases = sqliteTable('dispute_cases', {
  id: text('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  buyerId: text('buyer_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sellerId: text('seller_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  openedById: text('opened_by_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  openedByRole: text('opened_by_role', { enum: ['buyer', 'seller', 'staff'] }).notNull(),
  reason: text('reason', {
    enum: [
      'undisclosed_defect',
      'wrong_item',
      'measurement_mismatch',
      'fit_or_change_of_mind',
      'courier_damage',
      'non_delivery',
      'other',
    ],
  }).notNull(),
  requestedRemedy: text('requested_remedy', {
    enum: ['full_refund', 'partial_refund', 'return_and_refund', 'exchange', 'compensation', 'dismissed'],
  }).notNull(),
  detailsAr: text('details_ar').notNull(),
  evidenceJson: text('evidence_json').notNull().default('[]'),
  disputedAmountAgorot: integer('disputed_amount_agorot').notNull(),
  holdId: text('hold_id'),
  status: text('status', {
    enum: [
      'open_awaiting_response',
      'responded_under_review',
      'mutual_agreement',
      'decided',
      'appealed',
      'final_closed',
    ],
  }).notNull(),
  responseDueAt: text('response_due_at').notNull(),
  respondedAt: text('responded_at'),
  decidedRemedy: text('decided_remedy', {
    enum: ['full_refund', 'partial_refund', 'return_and_refund', 'exchange', 'compensation', 'dismissed'],
  }),
  decidedRefundAgorot: integer('decided_refund_agorot'),
  decisionSummaryAr: text('decision_summary_ar'),
  decidedById: text('decided_by_id').references(() => users.id, { onDelete: 'set null' }),
  decidedAt: text('decided_at'),
  refundProcessingStatus: text('refund_processing_status', {
    enum: ['not_applicable', 'pending_cash_refund', 'completed'],
  })
    .notNull()
    .default('not_applicable'),
  appealCount: integer('appeal_count').notNull().default(0),
  appealedById: text('appealed_by_id').references(() => users.id, { onDelete: 'set null' }),
  appealReasonAr: text('appeal_reason_ar'),
  appealedAt: text('appealed_at'),
  appealDecisionAr: text('appeal_decision_ar'),
  appealDecidedById: text('appeal_decided_by_id').references(() => users.id, { onDelete: 'set null' }),
  appealDecidedAt: text('appeal_decided_at'),
  holdReleasedAt: text('hold_released_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const disputeResponses = sqliteTable('dispute_responses', {
  id: text('id').primaryKey(),
  disputeId: text('dispute_id')
    .notNull()
    .references(() => disputeCases.id, { onDelete: 'cascade' }),
  authorId: text('author_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  authorRole: text('author_role', { enum: ['buyer', 'seller', 'staff'] }).notNull(),
  kind: text('kind', {
    enum: ['response', 'evidence', 'agreement_proposal', 'agreement_accepted', 'admin_note', 'appeal'],
  }).notNull(),
  bodyAr: text('body_ar').notNull(),
  evidenceJson: text('evidence_json').notNull().default('[]'),
  proposedRemedy: text('proposed_remedy', {
    enum: ['full_refund', 'partial_refund', 'return_and_refund', 'exchange', 'compensation', 'dismissed'],
  }),
  proposedAmountAgorot: integer('proposed_amount_agorot'),
  createdAt: text('created_at').notNull(),
});

export const buyerReliabilityEvents = sqliteTable('buyer_reliability_events', {
  id: text('id').primaryKey(),
  buyerId: text('buyer_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  orderId: text('order_id').references(() => orders.id, { onDelete: 'set null' }),
  disputeId: text('dispute_id').references(() => disputeCases.id, { onDelete: 'set null' }),
  eventType: text('event_type', {
    enum: ['justified_refusal', 'unjustified_refusal', 'no_show', 'emergency_exception'],
  }).notNull(),
  faultSource: text('fault_source', {
    enum: ['buyer', 'seller_misdescription', 'seller_defect', 'courier', 'external'],
  }).notNull(),
  countsAgainstReliability: integer('counts_against_reliability', { mode: 'boolean' })
    .notNull()
    .default(false),
  notesAr: text('notes_ar').notNull(),
  recordedById: text('recorded_by_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
});
