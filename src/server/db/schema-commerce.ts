import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { listingVariants, listings, users } from './schema-core';

export const inventoryReservations = sqliteTable('inventory_reservations', {
  id: text('id').primaryKey(),
  variantId: text('variant_id')
    .notNull()
    .references(() => listingVariants.id, { onDelete: 'cascade' }),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  holderUserId: text('holder_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['inspection_hold', 'checkout_hold', 'order_allocation'] }).notNull(),
  qty: integer('qty').notNull(),
  status: text('status', { enum: ['active', 'converted', 'released', 'expired'] }).notNull(),
  inspectionId: text('inspection_id'),
  checkoutSessionId: text('checkout_session_id'),
  orderId: text('order_id'),
  expiresAt: text('expires_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const inspectionRequests = sqliteTable('inspection_requests', {
  id: text('id').primaryKey(),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  variantId: text('variant_id')
    .notNull()
    .references(() => listingVariants.id, { onDelete: 'cascade' }),
  requesterId: text('requester_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sellerId: text('seller_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  status: text('status', {
    enum: [
      'requested',
      'confirmed_reserved',
      'report_ready',
      'proceeded',
      'declined',
      'expired',
      'cancelled',
    ],
  }).notNull(),
  feeAgorot: integer('fee_agorot').notNull().default(500),
  finding: text('finding', { enum: ['match', 'disclosed_flaw', 'material_mismatch'] }),
  reportNotes: text('report_notes'),
  feePayer: text('fee_payer', { enum: ['requester', 'seller'] }),
  sellerConfirmedAt: text('seller_confirmed_at'),
  fulfillmentExpiresAt: text('fulfillment_expires_at'),
  reportReceivedAt: text('report_received_at'),
  decisionExpiresAt: text('decision_expires_at'),
  decidedAt: text('decided_at'),
  feeCollectionStatus: text('fee_collection_status', {
    enum: ['pending', 'collected_cash', 'deducted_seller_ledger', 'waived'],
  })
    .notNull()
    .default('pending'),
  feeReceiptRef: text('fee_receipt_ref'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const threads = sqliteTable('threads', {
  id: text('id').primaryKey(),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  buyerId: text('buyer_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sellerId: text('seller_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const messages = sqliteTable('messages', {
  id: text('id').primaryKey(),
  threadId: text('thread_id')
    .notNull()
    .references(() => threads.id, { onDelete: 'cascade' }),
  senderId: text('sender_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['structured', 'text'] }).notNull(),
  bodyAr: text('body_ar').notNull(),
  createdAt: text('created_at').notNull(),
});

export const blockedMessageAttempts = sqliteTable('blocked_message_attempts', {
  id: text('id').primaryKey(),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  matchedCategory: text('matched_category').notNull(),
  createdAt: text('created_at').notNull(),
});

export const offers = sqliteTable('offers', {
  id: text('id').primaryKey(),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  variantId: text('variant_id')
    .notNull()
    .references(() => listingVariants.id, { onDelete: 'cascade' }),
  buyerId: text('buyer_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sellerId: text('seller_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  offeredPriceAgorot: integer('offered_price_agorot').notNull(),
  counterPriceAgorot: integer('counter_price_agorot'),
  agreedPriceAgorot: integer('agreed_price_agorot'),
  turn: text('turn', { enum: ['seller', 'buyer'] }).notNull(),
  status: text('status', { enum: ['pending', 'countered', 'accepted', 'rejected', 'expired'] }).notNull(),
  expiresAt: text('expires_at').notNull(),
  acceptedCheckoutExpiresAt: text('accepted_checkout_expires_at'),
  maxQuantity: integer('max_quantity').notNull().default(1),
  consumedByOrderId: text('consumed_by_order_id'),
  consumedAt: text('consumed_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const cartItems = sqliteTable('cart_items', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  variantId: text('variant_id')
    .notNull()
    .references(() => listingVariants.id, { onDelete: 'cascade' }),
  quantity: integer('quantity').notNull().default(1),
  offerId: text('offer_id').references(() => offers.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
});

export const checkoutSessions = sqliteTable('checkout_sessions', {
  id: text('id').primaryKey(),
  buyerId: text('buyer_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  fulfillmentMethod: text('fulfillment_method', {
    enum: ['shop_pickup', 'hub_delivery', 'direct_courier'],
  }).notNull(),
  status: text('status', { enum: ['active', 'submitted', 'expired', 'cancelled'] }).notNull(),
  quotedDeliveryFeeAgorot: integer('quoted_delivery_fee_agorot'),
  itemsSnapshotJson: text('items_snapshot_json').notNull(),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const orders = sqliteTable('orders', {
  id: text('id').primaryKey(),
  checkoutGroupId: text('checkout_group_id').notNull(),
  checkoutSessionId: text('checkout_session_id')
    .notNull()
    .references(() => checkoutSessions.id, { onDelete: 'cascade' }),
  buyerId: text('buyer_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sellerId: text('seller_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sellerChannel: text('seller_channel', { enum: ['personal', 'merchant'] }).notNull(),
  serviceMode: text('service_mode', { enum: ['self', 'managed'] }).notNull(),
  fulfillmentMethod: text('fulfillment_method', {
    enum: ['shop_pickup', 'hub_delivery', 'direct_courier'],
  }).notNull(),
  status: text('status', {
    enum: ['pending_seller_confirmation', 'confirmed_preparing', 'ready_for_handover', 'completed', 'cancelled'],
  }).notNull(),
  paymentStatus: text('payment_status', {
    enum: ['outstanding', 'collected', 'partially_refunded', 'refunded'],
  })
    .notNull()
    .default('outstanding'),
  subtotalAgorot: integer('subtotal_agorot').notNull(),
  quotedDeliveryFeeAgorot: integer('quoted_delivery_fee_agorot').notNull().default(0),
  deliveryFeeAgorot: integer('delivery_fee_agorot').notNull().default(0),
  shippingConsentAt: text('shipping_consent_at'),
  commissionRateBps: integer('commission_rate_bps').notNull(),
  commissionAgorot: integer('commission_agorot').notNull(),
  sellerProceedsAgorot: integer('seller_proceeds_agorot').notNull(),
  returnPolicyCode: text('return_policy_code', {
    enum: ['individual_discretion', 'merchant_48h_fit'],
  })
    .notNull()
    .default('individual_discretion'),
  returnWindowHours: integer('return_window_hours').notNull().default(24),
  confirmByAt: text('confirm_by_at').notNull(),
  readyByAt: text('ready_by_at').notNull(),
  confirmedAt: text('confirmed_at'),
  confirmedLate: integer('confirmed_late', { mode: 'boolean' }).notNull().default(false),
  cancelledAt: text('cancelled_at'),
  cancellationType: text('cancellation_type'),
  cancelReason: text('cancel_reason'),
  custodyStatus: text('custody_status', {
    enum: ['with_seller', 'at_hub', 'dispatched_courier', 'handed_over', 'refunded', 'cancelled'],
  })
    .notNull()
    .default('with_seller'),
  arrivedAtHubAt: text('arrived_at_hub_at'),
  handedOverAt: text('handed_over_at'),
  isDisputed: integer('is_disputed', { mode: 'boolean' }).notNull().default(false),
  disputeReason: text('dispute_reason'),
  sellerPickupPhone: text('seller_pickup_phone'),
  refundedAt: text('refunded_at'),
  inboundCostAgorot: integer('inbound_cost_agorot').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const orderItems = sqliteTable('order_items', {
  id: text('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  variantId: text('variant_id')
    .notNull()
    .references(() => listingVariants.id, { onDelete: 'cascade' }),
  sellerChannel: text('seller_channel', { enum: ['personal', 'merchant'] })
    .notNull()
    .default('personal'),
  serviceMode: text('service_mode', { enum: ['self', 'managed'] })
    .notNull()
    .default('self'),
  titleArSnapshot: text('title_ar_snapshot').notNull(),
  descriptionArSnapshot: text('description_ar_snapshot').notNull().default(''),
  photoUrlSnapshot: text('photo_url_snapshot'),
  sizeLabel: text('size_label').notNull(),
  colorAr: text('color_ar').notNull(),
  quantity: integer('quantity').notNull(),
  unitPriceAgorot: integer('unit_price_agorot').notNull(),
  lineTotalAgorot: integer('line_total_agorot').notNull(),
  commissionRateBps: integer('commission_rate_bps').notNull().default(500),
  commissionAgorot: integer('commission_agorot').notNull().default(0),
  returnPolicyCode: text('return_policy_code', {
    enum: ['individual_discretion', 'merchant_48h_fit'],
  })
    .notNull()
    .default('individual_discretion'),
  returnWindowHours: integer('return_window_hours').notNull().default(24),
  offerId: text('offer_id').references(() => offers.id, { onDelete: 'set null' }),
  inspectionId: text('inspection_id').references(() => inspectionRequests.id, { onDelete: 'set null' }),
});

export const consolidationGroups = sqliteTable('consolidation_groups', {
  checkoutGroupId: text('checkout_group_id').primaryKey(),
  buyerId: text('buyer_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  fulfillmentMethod: text('fulfillment_method', {
    enum: ['shop_pickup', 'hub_delivery', 'direct_courier'],
  }).notNull(),
  status: text('status', {
    enum: ['waiting_arrivals', 'delayed_buyer_choice', 'ready_for_collection', 'dispatched', 'completed'],
  }).notNull(),
  consolidationStartedAt: text('consolidation_started_at'),
  consolidationExpiresAt: text('consolidation_expires_at'),
  collectionStartedAt: text('collection_started_at'),
  collectionExpiresAt: text('collection_expires_at'),
  remindersSentJson: text('reminders_sent_json').notNull().default('[]'),
  reminderRecordsJson: text('reminder_records_json').notNull().default('[]'),
  extraShippingConsentAgorot: integer('extra_shipping_consent_agorot').notNull().default(0),
  approvedExtraShippingAt: text('approved_extra_shipping_at'),
  dispatchedOrderIdsJson: text('dispatched_order_ids_json').notNull().default('[]'),
  buyerDelayChoice: text('buyer_delay_choice'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});
