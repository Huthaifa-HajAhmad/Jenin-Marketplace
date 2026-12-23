import { getHeldCase } from '../../services/held-case';
import type { Hono } from 'hono';
import { z } from 'zod';
import { wholeNumber } from '../../../shared/contracts/zod3-behaviour';
import type { CashCollectionProvider } from '../../adapters/cash-collection';
import {
  getOrderRefundSummary,
  processPartialOrderRefund,
} from '../../services/refund-service';
import { releaseOrderDisputeHold } from '../../services/settlement-service';
import { requireStaff, type AppDependencies } from '../context';

export const partialRefundItemSchema = z
  .object({
    orderItemId: z.string().min(1),
    refundedQty: wholeNumber().min(0).max(999).optional(),
    principalAgorot: wholeNumber().min(0).max(50_000_000).optional(),
  })
  .refine((v) => v.refundedQty !== undefined || v.principalAgorot !== undefined, {
    message: 'يجب تحديد الكمية أو المبلغ لكل بند في الاسترداد الجزئي.',
  });

export const partialRefundSchema = z
  .object({
    reason: z.string().trim().min(3, 'سبب الاسترداد الجزئي مطلوب.').max(400),
    items: z.array(partialRefundItemSchema).min(1).max(100).optional(),
    principalAgorot: wholeNumber().min(0).max(50_000_000).optional(),
    deliveryRefundAgorot: wholeNumber().min(0).max(1_000_000).optional(),
    receiptRef: z.string().trim().min(1).max(80).optional(),
    actualRefundedAgorot: wholeNumber().min(0).max(50_000_000).optional(),
    releaseDisputeHold: z.boolean().optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .refine(
    (v) =>
      (v.items !== undefined && v.items.length > 0) ||
      v.principalAgorot !== undefined ||
      (v.deliveryRefundAgorot !== undefined && v.deliveryRefundAgorot > 0),
    {
      message: 'يجب تحديد بنود أو مبلغ للاسترداد الجزئي.',
    },
  );

export const releaseDisputeHoldSchema = z.object({
  reason: z.string().trim().min(3).max(400).optional(),
});

export function registerRefundRoutes(
  app: Hono,
  deps: AppDependencies,
  cashProvider: CashCollectionProvider,
): void {
  app.get('/api/admin/orders/:id/refunds', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const res = getOrderRefundSummary(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      c.req.param('id'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/admin/orders/:id/partial-refund', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = partialRefundSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'بيانات الاسترداد الجزئي غير صالحة.' },
        400,
      );
    }

    const res = await processPartialOrderRefund(
      { db: deps.db, sqlite: deps.sqlite, cashProvider, now: deps.now },
      staffOrRes.id,
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/admin/orders/:id/dispute-hold/release', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => ({}));
    const parsed = releaseDisputeHoldSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'بيانات فك تعليق النزاع غير صالحة.' },
        400,
      );
    }

    if (getHeldCase(deps.db, c.req.param('id'))) {
      return c.json({ error: 'التعليق مرتبط بقضية تتطلب قراراً أو استرداداً.' }, 409);
    }
    const res = releaseOrderDisputeHold(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      c.req.param('id'),
      parsed.data.reason,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });
}
