import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { inspectionRequests, orderItems, orders } from './schema-commerce';
import { users } from './schema-core';

export const financialOperations = sqliteTable('financial_operations', {
  id: text('id').primaryKey(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  operationType: text('operation_type', {
    enum: ['order_collection', 'buyer_refund', 'seller_payout', 'inspection_fee_collection'],
  }).notNull(),
  entityId: text('entity_id').notNull(),
  status: text('status', { enum: ['pending', 'succeeded', 'failed', 'not_paid'] }).notNull(),
  amountAgorot: integer('amount_agorot').notNull(),
  providerRef: text('provider_ref'),
  receiptKey: text('receipt_key'),
  resultJson: text('result_json'),
  errorText: text('error_text'),
  createdAt: text('created_at').notNull(),
  completedAt: text('completed_at'),
});

export const cashCollectionEvents = sqliteTable('cash_collection_events', {
  id: text('id').primaryKey(),
  orderId: text('order_id').references(() => orders.id, { onDelete: 'cascade' }),
  inspectionId: text('inspection_id').references(() => inspectionRequests.id, { onDelete: 'cascade' }),
  settlementId: text('settlement_id'),
  operationId: text('operation_id').references(() => financialOperations.id, { onDelete: 'set null' }),
  eventType: text('event_type', {
    enum: [
      'shop_receipt',
      'courier_collection',
      'courier_remittance',
      'seller_payout',
      'buyer_refund',
      'inspection_fee_receipt',
    ],
  }).notNull(),
  custodian: text('custodian', { enum: ['shop', 'courier', 'bank'] }).notNull(),
  receiptRef: text('receipt_ref').notNull(),
  receiptKey: text('receipt_key'),
  paymentChannel: text('payment_channel', { enum: ['cash', 'bank'] }),
  expectedAgorot: integer('expected_agorot').notNull(),
  actualAgorot: integer('actual_agorot').notNull(),
  deliveryFeeAgorot: integer('delivery_fee_agorot').notNull().default(0),
  varianceAgorot: integer('variance_agorot').notNull().default(0),
  recordedById: text('recorded_by_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  notes: text('notes'),
  createdAt: text('created_at').notNull(),
});

export const ledgerEntries = sqliteTable('ledger_entries', {
  id: text('id').primaryKey(),
  sellerId: text('seller_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  orderId: text('order_id').references(() => orders.id, { onDelete: 'cascade' }),
  inspectionId: text('inspection_id').references(() => inspectionRequests.id, { onDelete: 'cascade' }),
  settlementId: text('settlement_id'),
  entryType: text('entry_type', {
    enum: [
      'order_gross_collected',
      'platform_commission',
      'inspection_fee_seller',
      'inbound_transport_deduction',
      'dispute_hold',
      'dispute_release',
      'partial_refund_gross_reversal',
      'partial_refund_commission_reversal',
      'full_refund_gross_reversal',
      'full_refund_commission_reversal',
      'payout_disbursed',
    ],
  }).notNull(),
  amountAgorot: integer('amount_agorot').notNull(),
  eligibleAt: text('eligible_at').notNull(),
  policySnapshotJson: text('policy_snapshot_json').notNull(),
  descriptionAr: text('description_ar').notNull(),
  createdAt: text('created_at').notNull(),
});

export const weeklySettlements = sqliteTable('weekly_settlements', {
  id: text('id').primaryKey(),
  sellerId: text('seller_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  cutoffAt: text('cutoff_at').notNull(),
  payoutMethod: text('payout_method', { enum: ['cash_shop', 'bank_transfer'] }).notNull(),
  grossAgorot: integer('gross_agorot').notNull(),
  refundsAgorot: integer('refunds_agorot').notNull(),
  commissionNetAgorot: integer('commission_net_agorot').notNull(),
  inspectionDeductionsAgorot: integer('inspection_deductions_agorot').notNull(),
  inboundDeductionsAgorot: integer('inbound_deductions_agorot').notNull(),
  pendingEligibilityAgorot: integer('pending_eligibility_agorot').notNull(),
  disputedHeldAgorot: integer('disputed_held_agorot').notNull(),
  payableAgorot: integer('payable_agorot').notNull(),
  transferFeeAgorot: integer('transfer_fee_agorot').notNull().default(0),
  netDisbursedAgorot: integer('net_disbursed_agorot').notNull(),
  reconciliationDiffAgorot: integer('reconciliation_diff_agorot').notNull(),
  status: text('status', { enum: ['ready', 'paid', 'invalidated'] }).notNull(),
  invalidationReason: text('invalidation_reason'),
  payoutReceiptRef: text('payout_receipt_ref'),
  paidAt: text('paid_at'),
  createdAt: text('created_at').notNull(),
});

export const settlementAllocations = sqliteTable('settlement_allocations', {
  id: text('id').primaryKey(),
  settlementId: text('settlement_id')
    .notNull()
    .references(() => weeklySettlements.id, { onDelete: 'cascade' }),
  ledgerEntryId: text('ledger_entry_id')
    .notNull()
    .references(() => ledgerEntries.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['active', 'voided'] }).notNull().default('active'),
  createdAt: text('created_at').notNull(),
  voidedAt: text('voided_at'),
});

export const refundAllocations = sqliteTable('refund_allocations', {
  id: text('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  orderItemId: text('order_item_id')
    .notNull()
    .references(() => orderItems.id, { onDelete: 'cascade' }),
  operationId: text('operation_id').references(() => financialOperations.id, { onDelete: 'set null' }),
  refundedQty: integer('refunded_qty').notNull(),
  principalAgorot: integer('principal_agorot').notNull(),
  deliveryRefundAgorot: integer('delivery_refund_agorot').notNull().default(0),
  commissionReversedAgorot: integer('commission_reversed_agorot').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

export const disputeHolds = sqliteTable('dispute_holds', {
  id: text('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  sellerId: text('seller_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  openedById: text('opened_by_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  amountAgorot: integer('amount_agorot').notNull(),
  reason: text('reason').notNull(),
  status: text('status', { enum: ['active', 'released'] }).notNull(),
  openedAt: text('opened_at').notNull(),
  releasedAt: text('released_at'),
});
