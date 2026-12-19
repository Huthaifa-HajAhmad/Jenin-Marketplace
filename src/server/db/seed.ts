import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type Database from 'better-sqlite3';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { LocalDiskImageStorage, type ImageStorageProvider } from '../adapters/image-storage';
import { openDatabase, syncListingFts, type AppDb } from './connection';
import { listingPhotos, listingVariants, listings, users } from './schema';
import {
  CATEGORY_SPECS,
  CONDITION_META,
  type AllowedCategory,
  type ConditionGrade,
} from '../../domain/listings/rules';
import { normalizeArabicSearch } from '../../shared/arabic/normalize';

async function generateGarmentPlaceholder(
  bgHex: string,
  accentHex: string,
  label: string,
): Promise<{ display: Buffer; thumb: Buffer }> {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="600" height="720" viewBox="0 0 600 720">
      <rect width="600" height="720" fill="${bgHex}"/>
      <path d="M180 150 L245 110 C275 135 325 135 355 110 L420 150 L500 220 L455 295 L415 260 L415 585 L185 585 L185 260 L145 295 L100 220 Z"
        fill="${accentHex}" opacity="0.88" stroke="#1E2923" stroke-width="6" stroke-linejoin="round"/>
      <text x="300" y="655" font-size="26" font-family="sans-serif" fill="#1E2923" text-anchor="middle">${label}</text>
    </svg>
  `;
  const display = await sharp(Buffer.from(svg)).webp({ quality: 82 }).toBuffer();
  const thumb = await sharp(display).resize(300, 360, { fit: 'inside' }).webp({ quality: 75 }).toBuffer();
  return { display, thumb };
}

export async function seedDatabase(params: {
  db: AppDb;
  sqlite: Database.Database;
  imageStorage: ImageStorageProvider;
}) {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEV_SEED !== 'true') {
    throw new Error('Development seedDatabase cannot run in production without ALLOW_DEV_SEED=true.');
  }
  const { db, sqlite, imageStorage } = params;
  const existing = db.select({ id: users.id }).from(users).limit(1).all();
  if (existing.length > 0) {
    return { seeded: false };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const in60Days = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000).toISOString();

  const adminId = 'usr_admin_jenin';
  const merchantId = 'usr_merchant_yasmeen';
  const personalSellerId = 'usr_seller_layla';

  db.insert(users)
    .values([
      {
        id: adminId,
        phoneE164: '+970599000001',
        phoneVerified: true,
        isAdultConfirmed: true,
        role: 'admin',
        aliasName: 'إدارة سوق جنين',
        area: 'جنين',
        isApprovedMerchant: false,
        merchantApplicationStatus: 'none',
        isFlagged: false,
        completedSalesCount: 0,
        createdAt: nowIso,
      },
      {
        id: merchantId,
        phoneE164: '+970599111222',
        phoneVerified: true,
        isAdultConfirmed: true,
        role: 'user',
        aliasName: 'أبو كريم - جنين',
        shopName: 'بوتيك الياسمين - جنين',
        area: 'جنين - وسط البلد',
        isApprovedMerchant: true,
        merchantApplicationStatus: 'approved',
        merchantProofNote: 'محل ملابس نسائية في شارع أبو بكر',
        isFlagged: false,
        completedSalesCount: 14,
        createdAt: nowIso,
      },
      {
        id: personalSellerId,
        phoneE164: '+972521234567',
        phoneVerified: true,
        isAdultConfirmed: true,
        role: 'user',
        aliasName: 'ليلى - قباطية',
        area: 'قباطية',
        isApprovedMerchant: false,
        merchantApplicationStatus: 'none',
        isFlagged: false,
        completedSalesCount: 3,
        createdAt: nowIso,
      },
    ])
    .run();

  const samples = [
    {
      id: 'lst_seed_dress_merchant',
      sellerId: merchantId,
      sellerChannel: 'merchant' as const,
      listingType: 'sale' as const,
      serviceMode: 'self' as const,
      category: 'dresses',
      titleAr: 'فستان سهرة مطرز — تصفية موسمية',
      descriptionAr: 'فستان سهرة أخضر زمردي جديد بالتاغ من تصفية الموسم الماضي في بوتيك الياسمين.',
      brand: 'Yasmine Studio',
      colorAr: 'أخضر زمردي',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'new_with_tags',
      measurements: { chestWidthCm: 46, waistCm: 38, lengthCm: 140 },
      priceAgorot: 17000,
      regularPriceAgorot: 20000,
      discountPct: 15,
      feeRateBps: 500,
      expectedFeeAgorot: 850,
      expectedProceedsAgorot: 16150,
      area: 'جنين - وسط البلد',
      moderationStatus: 'active' as const,
      isInspected: true,
      expiresAt: in30Days,
      bg: '#EAE4D7',
      accent: '#295B42',
      label: 'فستان سهرة ₪170',
    },
    {
      id: 'lst_seed_jacket_personal_of_merchant',
      sellerId: merchantId,
      sellerChannel: 'personal' as const,
      listingType: 'sale' as const,
      serviceMode: 'self' as const,
      category: 'jackets',
      titleAr: 'جاكيت جينز شخصي لبسة واحدة',
      descriptionAr: 'جاكيت شخصي من خزانتي الخاصة، ملبوس مرة واحدة فقط، نظيف وخالي من العيوب.',
      brand: 'Levi’s',
      colorAr: 'أزرق داكن',
      sizeLabel: 'L',
      sizeType: 'letter',
      condition: 'worn_once',
      measurements: { chestWidthCm: 54, lengthCm: 66 },
      priceAgorot: 9500,
      regularPriceAgorot: null,
      discountPct: null,
      feeRateBps: 500,
      expectedFeeAgorot: 475,
      expectedProceedsAgorot: 9025,
      area: 'جنين - وسط البلد',
      moderationStatus: 'active' as const,
      isInspected: false,
      expiresAt: in60Days,
      bg: '#E8ECEF',
      accent: '#2C4C6E',
      label: 'جاكيت شخصي ₪95',
    },
    {
      id: 'lst_seed_jeans_layla',
      sellerId: personalSellerId,
      sellerChannel: 'personal' as const,
      listingType: 'sale' as const,
      serviceMode: 'managed' as const,
      category: 'trousers',
      titleAr: 'بنطلون جينز أزرق كالجديد (خدمة خلّيها علينا)',
      descriptionAr: 'بنطلون جينز مريح بحالة كالجديد، مُدار ومفحوص عبر خدمة خلّيها علينا في المحل.',
      brand: 'Zara',
      colorAr: 'أزرق فاتح',
      sizeLabel: '38',
      sizeType: 'eu',
      condition: 'like_new',
      measurements: { waistCm: 39, inseamCm: 76 },
      priceAgorot: 10000,
      regularPriceAgorot: null,
      discountPct: null,
      feeRateBps: 2000,
      expectedFeeAgorot: 2000,
      expectedProceedsAgorot: 8000,
      area: 'قباطية',
      moderationStatus: 'active' as const,
      isInspected: true,
      expiresAt: in60Days,
      bg: '#E7EEF3',
      accent: '#3B6E8C',
      label: 'بنطلون مُدار ₪100',
    },
    {
      id: 'lst_seed_abaya_donation',
      sellerId: personalSellerId,
      sellerChannel: 'personal' as const,
      listingType: 'donation' as const,
      serviceMode: 'self' as const,
      category: 'abayas',
      titleAr: 'عباية سوداء نظيفة للتبرع',
      descriptionAr: 'عباية مناسبة ومغسولة وبحالة ممتازة متاحة للتبرع بخصوصية كاملة.',
      brand: null,
      colorAr: 'أسود',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'excellent',
      measurements: { lengthCm: 142, chestWidthCm: 52 },
      priceAgorot: 0,
      regularPriceAgorot: null,
      discountPct: null,
      feeRateBps: 0,
      expectedFeeAgorot: 0,
      expectedProceedsAgorot: 0,
      area: 'قباطية',
      moderationStatus: 'active' as const,
      isInspected: false,
      expiresAt: in30Days,
      bg: '#EFECE6',
      accent: '#3D3B38',
      label: 'تبرع مجاني',
    },
    {
      id: 'lst_seed_pending_coat',
      sellerId: personalSellerId,
      sellerChannel: 'personal' as const,
      listingType: 'sale' as const,
      serviceMode: 'self' as const,
      category: 'jackets',
      titleAr: 'معطف شتوي صوف بانتظار المراجعة',
      descriptionAr: 'معطف صوف دافئ باللون الجملي بانتظار موافقة فريق المراجعة.',
      brand: 'Mango',
      colorAr: 'جملي',
      sizeLabel: 'S',
      sizeType: 'letter',
      condition: 'excellent',
      measurements: { chestWidthCm: 48, lengthCm: 94 },
      priceAgorot: 12000,
      regularPriceAgorot: null,
      discountPct: null,
      feeRateBps: 500,
      expectedFeeAgorot: 600,
      expectedProceedsAgorot: 11400,
      area: 'قباطية',
      moderationStatus: 'pending_review' as const,
      isInspected: false,
      expiresAt: in60Days,
      bg: '#F3ECE1',
      accent: '#9A6324',
      label: 'بانتظار المراجعة',
    },
  ];

  for (const item of samples) {
    const img = await generateGarmentPlaceholder(item.bg, item.accent, item.label);
    const photoId = `pho_seed_${crypto.randomUUID().slice(0, 8)}`;
    const displayKey = `${photoId}-display.webp`;
    const thumbKey = `${photoId}-thumb.webp`;
    await imageStorage.put(displayKey, img.display, 'image/webp');
    await imageStorage.put(thumbKey, img.thumb, 'image/webp');

    const categoryKeywords = CATEGORY_SPECS[item.category as AllowedCategory]?.searchKeywords.join(' ') ?? '';
    const conditionAr = CONDITION_META[item.condition as ConditionGrade]?.ar ?? '';
    const normalizedText = normalizeArabicSearch(
      `${item.titleAr} ${item.descriptionAr} ${item.brand ?? ''} ${item.colorAr} ${item.sizeLabel} ${item.area} ${conditionAr} ${categoryKeywords}`,
    );

    db.insert(listings)
      .values({
        id: item.id,
        sellerId: item.sellerId,
        sellerChannel: item.sellerChannel,
        editorMode: item.sellerChannel === 'merchant' ? 'advanced' : 'simple',
        listingType: item.listingType,
        serviceMode: item.serviceMode,
        category: item.category,
        titleAr: item.titleAr,
        descriptionAr: item.descriptionAr,
        brand: item.brand,
        colorAr: item.colorAr,
        sizeLabel: item.sizeLabel,
        sizeType: item.sizeType,
        condition: item.condition,
        isSealed: false,
        noKnownDefects: true,
        defectsJson: '[]',
        defectDetails: null,
        measurementsJson: JSON.stringify(item.measurements),
        priceAgorot: item.priceAgorot,
        regularPriceAgorot: item.regularPriceAgorot,
        discountPct: item.discountPct,
        estimatedValueAgorot: item.serviceMode === 'managed' ? item.priceAgorot : null,
        privateMinPriceAgorot: null,
        feeRateBps: item.feeRateBps,
        expectedFeeAgorot: item.expectedFeeAgorot,
        expectedProceedsAgorot: item.expectedProceedsAgorot,
        isNegotiable: item.listingType === 'sale',
        fulfillmentOptionsJson: JSON.stringify(['shop_pickup', 'courier_delivery']),
        area: item.area,
        moderationStatus: item.moderationStatus,
        managedIntakeAt: item.serviceMode === 'managed' ? nowIso : null,
        moderationNote: null,
        isInspected: item.isInspected,
        hasCatalogPhoto: false,
        normalizedText,
        expiresAt: item.expiresAt,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    db.insert(listingVariants)
      .values({
        id: `var_${crypto.randomUUID().slice(0, 8)}`,
        listingId: item.id,
        sizeLabel: item.sizeLabel,
        colorAr: item.colorAr,
        physicalStock: 1,
        variantPriceAgorot: item.priceAgorot,
        isInspected: item.isInspected,
        createdAt: nowIso,
      })
      .run();

    db.insert(listingPhotos)
      .values({
        id: photoId,
        uploaderId: item.sellerId,
        listingId: item.id,
        displayKey,
        thumbKey,
        width: 600,
        height: 720,
        sortOrder: 0,
        createdAt: nowIso,
      })
      .run();

    syncListingFts(sqlite, item.id, normalizedText);
  }

  // Ensure existing row check stays valid
  const merchantRow = db.select().from(users).where(eq(users.id, merchantId)).get();
  return { seeded: true, merchantShop: merchantRow?.shopName ?? null };
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isCliEntry) {
  const dataDir = path.resolve(process.env.DATA_DIR ?? 'data');
  const { sqlite, db } = openDatabase(path.join(dataDir, 'jenin.db'));
  const storage = new LocalDiskImageStorage(path.join(dataDir, 'uploads'));
  seedDatabase({ db, sqlite, imageStorage: storage })
    .then((res) => {
      console.log('Seed result:', res);
    })
    .finally(() => {
      sqlite.close();
    });
}
