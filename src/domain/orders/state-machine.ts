import { formatShekels } from '../../shared/arabic/normalize';
import type { SellerChannel } from '../pricing/fees';

export type OrderStatus =
  | 'pending_seller_confirmation'
  | 'confirmed_preparing'
  | 'ready_for_handover'
  | 'completed'
  | 'cancelled';

export type CustodyStatus =
  | 'with_seller'
  | 'at_hub'
  | 'dispatched_courier'
  | 'handed_over'
  | 'refunded'
  | 'cancelled';

export type PaymentStatus = 'outstanding' | 'collected' | 'partially_refunded' | 'refunded';

export type FulfillmentMethod = 'shop_pickup' | 'hub_delivery' | 'direct_courier';

export type ReturnPolicyCode = 'individual_discretion' | 'merchant_48h_fit';

export interface TransitionGuardInput {
  status: OrderStatus;
  custodyStatus: CustodyStatus;
  paymentStatus: PaymentStatus;
  fulfillmentMethod: FulfillmentMethod;
  quotedDeliveryFeeAgorot: number;
}

export type TransitionGuardResult =
  | { ok: true }
  | { ok: false; status: 400 | 409; error: string };

export function determineReturnPolicyCode(sellerChannel: SellerChannel): ReturnPolicyCode {
  return sellerChannel === 'merchant' ? 'merchant_48h_fit' : 'individual_discretion';
}

export function canArriveAtHub(order: TransitionGuardInput): TransitionGuardResult {
  if (order.fulfillmentMethod === 'direct_courier') {
    return {
      ok: false,
      status: 409,
      error: 'طلبات التوصيل المباشر لا تمر عبر مركز التجميع.',
    };
  }
  if (order.status === 'cancelled' || order.status === 'completed') {
    return {
      ok: false,
      status: 409,
      error: 'لا يمكن تسجيل وصول طلب مكتمل أو ملغى.',
    };
  }
  if (order.custodyStatus !== 'with_seller') {
    return {
      ok: false,
      status: 409,
      error: 'تم تسجيل وصول هذا الطلب للمركز أو تحريك عهدته مسبقاً.',
    };
  }
  if (order.status !== 'confirmed_preparing') {
    return {
      ok: false,
      status: 409,
      error: 'يجب تأكيد الطلب من البائع أولاً قبل تسجيل وصوله للمركز.',
    };
  }
  return { ok: true };
}

export function canMarkReadyForCourier(order: TransitionGuardInput): TransitionGuardResult {
  if (order.fulfillmentMethod !== 'direct_courier') {
    return {
      ok: false,
      status: 400,
      error: 'هذا الإجراء مخصص لطلبات التوصيل المباشر فقط.',
    };
  }
  if (order.status !== 'confirmed_preparing' || order.custodyStatus !== 'with_seller') {
    return {
      ok: false,
      status: 409,
      error: 'لا يمكن تجهيز هذا الطلب للاستلام في مرحلته الحالية.',
    };
  }
  return { ok: true };
}

export function canDispatchToCourier(order: TransitionGuardInput): TransitionGuardResult {
  if (order.fulfillmentMethod === 'shop_pickup') {
    return {
      ok: false,
      status: 400,
      error: 'طلبات الاستلام من المحل لا تُسلَّم لمندوب التوصيل.',
    };
  }
  if (order.status === 'completed' || order.status === 'cancelled' || order.custodyStatus === 'dispatched_courier') {
    return {
      ok: false,
      status: 409,
      error: 'تم تسليم الطلب للمندوب أو إغلاقه مسبقاً.',
    };
  }
  if (order.fulfillmentMethod === 'hub_delivery') {
    if (order.status !== 'ready_for_handover' || order.custodyStatus !== 'at_hub') {
      return {
        ok: false,
        status: 409,
        error: 'يجب وصول الطلب وجاهزيته في المركز قبل تسليمه للمندوب.',
      };
    }
    return { ok: true };
  }
  if (
    (order.status !== 'confirmed_preparing' && order.status !== 'ready_for_handover') ||
    (order.custodyStatus !== 'with_seller' && order.custodyStatus !== 'at_hub')
  ) {
    return {
      ok: false,
      status: 409,
      error: 'يجب تأكيد الطلب أو تجهيزه قبل تسليمه لمندوب التوصيل.',
    };
  }
  return { ok: true };
}

export function canCompleteHandover(
  order: TransitionGuardInput,
  params: { custodian: 'shop' | 'courier'; deliveryFeeAgorot: number },
): TransitionGuardResult {
  if (
    order.status === 'completed' ||
    order.status === 'cancelled' ||
    order.paymentStatus === 'collected' ||
    order.paymentStatus === 'refunded'
  ) {
    return {
      ok: false,
      status: 409,
      error: 'الطلب مكتمل أو ملغى أو تم تحصيله مسبقاً.',
    };
  }

  if (order.fulfillmentMethod === 'shop_pickup') {
    if (params.custodian !== 'shop') {
      return {
        ok: false,
        status: 400,
        error: 'الاستلام من المحل يتم تسجيله بعهدة المحل فقط.',
      };
    }
    if (params.deliveryFeeAgorot !== 0) {
      return {
        ok: false,
        status: 400,
        error: 'الاستلام من المحل مجاني (\u2066₪0\u2069) ولا يجوز فرض أي رسوم توصيل.',
      };
    }
    if (order.custodyStatus !== 'at_hub' || order.status !== 'ready_for_handover') {
      return {
        ok: false,
        status: 409,
        error: 'يجب وصول القطعة إلى المحل وجاهزيتها للاستلام قبل إتمام التسليم والتحصيل.',
      };
    }
    return { ok: true };
  }

  if (params.custodian !== 'courier') {
    return {
      ok: false,
      status: 400,
      error: 'طلبات التوصيل تتطلب تسجيل التحصيل بعهدة شركة التوصيل.',
    };
  }

  if (order.fulfillmentMethod === 'hub_delivery') {
    if (
      (order.custodyStatus !== 'at_hub' && order.custodyStatus !== 'dispatched_courier') ||
      order.status !== 'ready_for_handover'
    ) {
      return {
        ok: false,
        status: 409,
        error: 'يجب وصول الطلب وجاهزيته في المركز قبل تسليمه لشركة التوصيل.',
      };
    }
  } else if (
    (order.status !== 'confirmed_preparing' && order.status !== 'ready_for_handover') ||
    (order.custodyStatus !== 'with_seller' &&
      order.custodyStatus !== 'dispatched_courier' &&
      !(order.custodyStatus === 'at_hub' && order.status === 'ready_for_handover'))
  ) {
    return {
      ok: false,
      status: 409,
      error: 'يجب تأكيد الطلب من البائع قبل إتمام التوصيل المباشر.',
    };
  }

  if (params.deliveryFeeAgorot !== order.quotedDeliveryFeeAgorot) {
    return {
      ok: false,
      status: 409,
      error: `أجرة التوصيل المدخلة (\u2066${formatShekels(params.deliveryFeeAgorot)}\u2069) لا تطابق الأجرة المعتمدة للطلب (\u2066${formatShekels(order.quotedDeliveryFeeAgorot)}\u2069).`,
    };
  }

  return { ok: true };
}
