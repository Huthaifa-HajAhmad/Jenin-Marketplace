import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  phoneE164: text('phone_e164').notNull().unique(),
  phoneVerified: integer('phone_verified', { mode: 'boolean' }).notNull().default(false),
  isAdultConfirmed: integer('is_adult_confirmed', { mode: 'boolean' }).notNull().default(false),
  role: text('role', { enum: ['user', 'staff', 'admin'] }).notNull().default('user'),
  aliasName: text('alias_name').notNull(),
  realName: text('real_name'),
  area: text('area').notNull().default('جنين'),
  isApprovedMerchant: integer('is_approved_merchant', { mode: 'boolean' }).notNull().default(false),
  merchantApplicationStatus: text('merchant_application_status', {
    enum: ['none', 'pending', 'approved', 'rejected'],
  })
    .notNull()
    .default('none'),
  shopName: text('shop_name'),
  merchantProofNote: text('merchant_proof_note'),
  isFlagged: integer('is_flagged', { mode: 'boolean' }).notNull().default(false),
  completedSalesCount: integer('completed_sales_count').notNull().default(0),
  payoutMethod: text('payout_method', { enum: ['cash_shop', 'bank_transfer'] })
    .notNull()
    .default('cash_shop'),
  bankTransferFeeAgorot: integer('bank_transfer_fee_agorot').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
});

export const otpChallenges = sqliteTable('otp_challenges', {
  invitationId: text('invitation_id'),
  staffConfirmed: integer('staff_confirmed'),
  id: text('id').primaryKey(),
  phoneE164: text('phone_e164').notNull(),
  codeHash: text('code_hash').notNull(),
  devPlainCode: text('dev_plain_code'),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: text('expires_at').notNull(),
  consumedAt: text('consumed_at'),
  createdAt: text('created_at').notNull(),
});

export const listings = sqliteTable('listings', {
  id: text('id').primaryKey(),
  sellerId: text('seller_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sellerChannel: text('seller_channel', { enum: ['personal', 'merchant'] }).notNull(),
  editorMode: text('editor_mode', { enum: ['simple', 'advanced'] }).notNull().default('simple'),
  listingType: text('listing_type', { enum: ['sale', 'donation'] }).notNull(),
  serviceMode: text('service_mode', { enum: ['self', 'managed'] }).notNull(),
  category: text('category').notNull(),
  titleAr: text('title_ar').notNull(),
  descriptionAr: text('description_ar').notNull(),
  brand: text('brand'),
  colorAr: text('color_ar').notNull(),
  sizeLabel: text('size_label').notNull(),
  sizeType: text('size_type').notNull(),
  condition: text('condition').notNull(),
  isSealed: integer('is_sealed', { mode: 'boolean' }).notNull().default(false),
  noKnownDefects: integer('no_known_defects', { mode: 'boolean' }).notNull().default(true),
  defectsJson: text('defects_json').notNull().default('[]'),
  defectDetails: text('defect_details'),
  measurementsJson: text('measurements_json').notNull().default('{}'),
  priceAgorot: integer('price_agorot').notNull(),
  regularPriceAgorot: integer('regular_price_agorot'),
  discountPct: real('discount_pct'),
  estimatedValueAgorot: integer('estimated_value_agorot'),
  privateMinPriceAgorot: integer('private_min_price_agorot'),
  feeRateBps: integer('fee_rate_bps').notNull(),
  expectedFeeAgorot: integer('expected_fee_agorot').notNull(),
  expectedProceedsAgorot: integer('expected_proceeds_agorot').notNull(),
  isNegotiable: integer('is_negotiable', { mode: 'boolean' }).notNull().default(false),
  fulfillmentOptionsJson: text('fulfillment_options_json').notNull().default('["shop_pickup"]'),
  area: text('area').notNull(),
  moderationStatus: text('moderation_status', {
    enum: ['pending_review', 'active', 'rejected', 'archived'],
  }).notNull(),
  archiveReason: text('archive_reason', {
    enum: ['expired', 'admin_report', 'admin_moderation', 'seller_manual', 'seller_withdrawn'],
  }),
  managedIntakeAt: text('managed_intake_at'),
  moderationNote: text('moderation_note'),
  isInspected: integer('is_inspected', { mode: 'boolean' }).notNull().default(false),
  hasCatalogPhoto: integer('has_catalog_photo', { mode: 'boolean' }).notNull().default(false),
  normalizedText: text('normalized_text').notNull(),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const listingVariants = sqliteTable('listing_variants', {
  id: text('id').primaryKey(),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  sizeLabel: text('size_label').notNull(),
  colorAr: text('color_ar').notNull(),
  physicalStock: integer('physical_stock').notNull().default(1),
  variantPriceAgorot: integer('variant_price_agorot'),
  isInspected: integer('is_inspected', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
});

export const listingPhotos = sqliteTable('listing_photos', {
  id: text('id').primaryKey(),
  uploaderId: text('uploader_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  listingId: text('listing_id').references(() => listings.id, { onDelete: 'cascade' }),
  displayKey: text('display_key').notNull(),
  thumbKey: text('thumb_key').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

export const moderationLogs = sqliteTable('moderation_logs', {
  id: text('id').primaryKey(),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  reviewerId: text('reviewer_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  decision: text('decision', { enum: ['approve', 'reject', 'archive'] }).notNull(),
  note: text('note'),
  createdAt: text('created_at').notNull(),
});

export const listingReports = sqliteTable('listing_reports', {
  id: text('id').primaryKey(),
  listingId: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  reporterId: text('reporter_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  reason: text('reason').notNull(),
  details: text('details').notNull(),
  status: text('status', { enum: ['open', 'dismissed', 'action_taken'] })
    .notNull()
    .default('open'),
  resolutionNote: text('resolution_note'),
  resolvedById: text('resolved_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
  resolvedAt: text('resolved_at'),
});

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

export const pilotInvitations = sqliteTable('pilot_invitations', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').unique(),
  userId: text('user_id')
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  note: text('note'),
  createdAt: text('created_at'),
  expiresAt: text('expires_at'),
  usedAt: text('used_at'),
  revokedAt: text('revoked_at'),
});

export * from './dispute-schema';
export * from './review-schema';
export * from './donation-schema';
export * from './report-schema';
export * from './notification-schema';
