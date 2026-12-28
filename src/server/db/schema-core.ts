import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  phoneE164: text('phone_e164').notNull().unique(),
  phoneVerified: integer('phone_verified', { mode: 'boolean' }).notNull().default(false),
  isAdultConfirmed: integer('is_adult_confirmed', { mode: 'boolean' }).notNull().default(false),
  role: text('role', { enum: ['user', 'staff', 'admin'] }).notNull().default('user'),
  /** One-way form of an admin's password. Never send it to a browser. */
  adminPasswordHash: text('admin_password_hash'),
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
  merchantDecisionNote: text('merchant_decision_note'),
  isFlagged: integer('is_flagged', { mode: 'boolean' }).notNull().default(false),
  completedSalesCount: integer('completed_sales_count').notNull().default(0),
  payoutMethod: text('payout_method', { enum: ['cash_shop', 'bank_transfer'] })
    .notNull()
    .default('cash_shop'),
  bankTransferFeeAgorot: integer('bank_transfer_fee_agorot').notNull().default(0),
  bankName: text('bank_name'),
  bankIban: text('bank_iban'),
  bankHolderName: text('bank_holder_name'),
  createdAt: text('created_at').notNull(),
});

export const googleAccounts = sqliteTable('google_accounts', {
  subject: text('subject').primaryKey(),
  userId: text('user_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
});

export const pendingGoogleLinks = sqliteTable('pending_google_links', {
  tokenHash: text('token_hash').primaryKey(),
  subject: text('subject').notNull(),
  label: text('label'),
  suggestedName: text('suggested_name'),
  mode: text('mode', { enum: ['link', 'signup'] }).notNull().default('link'),
  expiresAt: text('expires_at').notNull(),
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
    enum: ['expired', 'admin_report', 'admin_moderation', 'seller_manual', 'seller_withdrawn', 'member_removed'],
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

export const rateLimitHits = sqliteTable('rate_limit_hits', {
  bucketKey: text('bucket_key').notNull(),
  hitAt: integer('hit_at').notNull(),
});
