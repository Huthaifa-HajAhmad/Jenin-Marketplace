import { apiFetch } from '@web/lib/http';

export interface AdminOrderRefundResult {
  ok: true;
  orderId: string;
  receiptRef: string;
  paymentStatus: string;
  refundedAgorot: number;
  principalReversedAgorot: number;
  deliveryRefundAgorot: number;
  commissionReversedAgorot: number;
  remainingRefundableAgorot: number;
}

export function executeAdminFullRefund(
  orderId: string,
  payload: {
    reason: string;
    actualRefundedAgorot?: number;
    receiptRef?: string;
    idempotencyKey?: string;
  },
) {
  return apiFetch<AdminOrderRefundResult>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/full-refund`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function executeAdminPartialRefund(
  orderId: string,
  payload: {
    reason: string;
    principalAgorot: number;
    deliveryRefundAgorot?: number;
    actualRefundedAgorot: number;
    receiptRef?: string;
    releaseDisputeHold: boolean;
    idempotencyKey?: string;
  },
) {
  return apiFetch<AdminOrderRefundResult>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/partial-refund`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}
