import type Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { type ListingType, type SellerChannel, type ServiceMode } from '../../domain/pricing/fees';
import type { AppDb } from '../db/connection';
import { offers } from '../db/schema';
import { getBuyerReliabilityView } from './dispute-reliability';
import type { PilotPaymentsMode } from '../settings';


export interface CheckoutServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  now?: () => Date;
  defaultParcelDeliveryFeeAgorot?: number;
  returnWindowHours?: number;
  merchantReturnWindowHours?: number;
  pilotPayments?: PilotPaymentsMode;
}

export function getBuyerFulfillmentRestriction(
  deps: CheckoutServiceDeps,
  buyerId: string,
): { codRestricted: boolean; requiresDeliveryPrepayment: boolean; shopPickupOnly: boolean } {
  const { summary } = getBuyerReliabilityView(
    { db: deps.db, sqlite: deps.sqlite, now: deps.now },
    buyerId,
  );
  return {
    codRestricted: summary.codRestricted,
    requiresDeliveryPrepayment: summary.requiresDeliveryPrepayment,
    shopPickupOnly:
      summary.codRestricted ||
      (summary.requiresDeliveryPrepayment && deps.pilotPayments === 'cash_only'),
  };
}

export function checkDeliveryEligibility(
  deps: CheckoutServiceDeps,
  buyerId: string,
  fulfillmentMethod: 'shop_pickup' | 'hub_delivery' | 'direct_courier',
): { ok: true } | { ok: false; status: 403; error: string } {
  if (fulfillmentMethod === 'shop_pickup') return { ok: true };
  const restriction = getBuyerFulfillmentRestriction(deps, buyerId);
  if (restriction.codRestricted) {
    return {
      ok: false,
      status: 403,
      error: 'الدفع عند التوصيل غير متاح حالياً لهذا الحساب. يمكنك اختيار الاستلام المجاني من المحل.',
    };
  }
  if (restriction.requiresDeliveryPrepayment && deps.pilotPayments === 'cash_only') {
    return {
      ok: false,
      status: 403,
      error: 'يتطلب التوصيل دفع رسوم الشحن مسبقاً؛ يرجى اختيار الاستلام المجاني من المحل حالياً.',
    };
  }
  return { ok: true };
}

export interface CheckoutLineRequest {
  cartItemId?: string;
  listingId: string;
  variantId: string;
  quantity: number;
  offerId?: string;
}

export interface SnapshotItem {
  listingId: string;
  variantId: string;
  sellerId: string;
  sellerChannel: SellerChannel;
  listingType: ListingType;
  serviceMode: ServiceMode;
  titleAr: string;
  descriptionAr: string;
  photoUrl: string | null;
  sizeLabel: string;
  colorAr: string;
  quantity: number;
  unitPriceAgorot: number;
  estimatedValueAgorot: number | null;
  offerId: string | null;
  inspectionId: string | null;
}

export function supportsFulfillment(
  optionsJson: string,
  method: 'shop_pickup' | 'hub_delivery' | 'direct_courier',
  context?: { serviceMode?: ServiceMode; hasInspectionHold?: boolean },
): boolean {
  let options: string[];
  try {
    const parsed = JSON.parse(optionsJson);
    options = Array.isArray(parsed) ? parsed : ['shop_pickup'];
  } catch {
    options = ['shop_pickup'];
  }
  if (method === 'shop_pickup') {
    return options.includes('shop_pickup');
  }
  if (method === 'direct_courier') {
    return options.includes('courier_delivery');
  }
  return (
    options.includes('courier_delivery') &&
    (options.includes('shop_pickup') || context?.serviceMode === 'managed' || Boolean(context?.hasInspectionHold))
  );
}

export function resolveValidOffer(
  db: AppDb,
  params: {
    offerId: string;
    buyerId: string;
    variantId: string;
    quantity: number;
    nowIso: string;
  },
) {
  const offer = db.select().from(offers).where(eq(offers.id, params.offerId)).get();
  if (!offer) {
    return { ok: false as const, status: 404 as const, error: 'العرض السعري غير موجود.' };
  }
  if (offer.buyerId !== params.buyerId) {
    return {
      ok: false as const,
      status: 403 as const,
      error: 'لا تملك صلاحية استخدام عرض سعري يخص مستخدماً آخر.',
    };
  }
  if (offer.variantId !== params.variantId) {
    return { ok: false as const, status: 400 as const, error: 'العرض السعري لا يطابق هذا المقاس.' };
  }
  if (offer.consumedAt !== null || offer.consumedByOrderId !== null) {
    return {
      ok: false as const,
      status: 409 as const,
      error: 'تم استخدام هذا العرض السعري في طلب سابق بالفعل.',
    };
  }
  if (offer.status === 'expired') {
    return { ok: false as const, status: 410 as const, error: 'انتهت مهلة إتمام الطلب للعرض المقبول.' };
  }
  if (offer.status !== 'accepted' || offer.agreedPriceAgorot === null) {
    return { ok: false as const, status: 409 as const, error: 'لم يتم قبول العرض السعري بعد.' };
  }
  if (offer.acceptedCheckoutExpiresAt && offer.acceptedCheckoutExpiresAt <= params.nowIso) {
    return { ok: false as const, status: 410 as const, error: 'انتهت مهلة إتمام الطلب للعرض المقبول.' };
  }
  if (params.quantity > offer.maxQuantity) {
    return {
      ok: false as const,
      status: 400 as const,
      error: `العرض المقبول يسري على كمية أقصاها ${offer.maxQuantity} قطعة فقط.`,
    };
  }
  return { ok: true as const, offer, agreedPriceAgorot: offer.agreedPriceAgorot };
}

/** After the buyer's own cancellation, the agreed price can be used again until the offer's own deadline. */
export function releaseAcceptedOffer(db: AppDb, orderId: string, nowIso: string) {
  db.update(offers).set({ consumedByOrderId: null, consumedAt: null, updatedAt: nowIso })
    .where(eq(offers.consumedByOrderId, orderId)).run();
}
