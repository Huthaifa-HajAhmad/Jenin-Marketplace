import type { Hono } from 'hono';
import { inArray } from 'drizzle-orm';
import {
  collectInspectionFeeSchema,
  delayChoiceSchema,
  disputeHoldSchema,
  extendCollectionSchema,
  fullRefundSchema,
  handoverOrderSchema,
  managedIntakeSchema,
  markSettlementPaidSchema,
  payoutMethodSchema,
  runWeeklySettlementSchema,
} from '../../../shared/contracts/api';
import type { CashCollectionProvider } from '../../adapters/cash-collection';
import { orderItems } from '../../db/schema';
import {
  applyBuyerDelayChoice,
  checkCollectionReminders,
  completeOrderHandover,
  extendCollectionWindow,
  getConsolidationGroupView,
  listAdminOrders,
  markOrderArrivedAtHub,
  recordManagedIntake,
} from '../../services/fulfillment-service';
import { getHeldCase } from '../../services/held-case';
import { getOrderRefundSummary } from '../../services/refund-service';
import { collectRequesterInspectionFee } from '../../services/inspection-service';
import {
  getSellerStatementView,
  listAdminSettlements,
  markSettlementPaid,
  placeOrderDisputeHold,
  processFullOrderRefund,
  runWeeklySettlement,
  updateSellerPayoutMethod,
} from '../../services/settlement-service';
import { requireStaff, requireVerifiedPhone, type AppDependencies } from '../context';
import { toAdminOrderDto, toBuyerOrderDto } from '../dto';

export function registerFulfillmentRoutes(
  app: Hono,
  deps: AppDependencies,
  cashProvider: CashCollectionProvider,
): void {
  app.post('/api/admin/managed/:listingId/intake', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => ({}));
    const parsed = managedIntakeSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات استلام غير صالحة.' }, 400);
    }

    const res = recordManagedIntake(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      c.req.param('listingId'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/admin/inspections/:id/collect-fee', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = collectInspectionFeeSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات تحصيل رسوم الفحص غير صالحة.' }, 400);
    }

    const res = await collectRequesterInspectionFee(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        cashProvider,
        now: deps.now,
      },
      staffOrRes.id,
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.get('/api/admin/orders', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    const rows = listAdminOrders({ db: deps.db, sqlite: deps.sqlite, now: deps.now });
    return c.json({
      items: rows.map((o) => {
        const held = getHeldCase(deps.db, o.id);
        const refundSummary = held ? getOrderRefundSummary({ db: deps.db, sqlite: deps.sqlite, now: deps.now }, o.id) : null;
        const totalRefundable =
          refundSummary && refundSummary.ok
            ? refundSummary.remainingRefundableCashAgorot
            : o.subtotalAgorot + (o.deliveryFeeAgorot ?? 0);
        const hasBlockingDisputeCase =
          (o.serviceMode === 'managed' && (!held || held.refundProcessingStatus !== 'pending_cash_refund')) ||
          (held !== undefined &&
            (held.status === 'appealed' ||
              held.refundProcessingStatus !== 'pending_cash_refund' ||
              held.decidedRefundAgorot !== totalRefundable));
        return { ...toAdminOrderDto(o, o.items), buyerAlias: o.buyerAlias, delivery: o.delivery, hasBlockingDisputeCase };
      }),
    });
  });

  app.post('/api/admin/orders/:id/arrive-hub', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const res = markOrderArrivedAtHub(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      c.req.param('id'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/admin/orders/:id/handover', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = handoverOrderSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات التسليم غير صالحة.' }, 400);
    }

    const res = await completeOrderHandover(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        cashProvider,
        now: deps.now,
        returnWindowHours: deps.config?.returnWindowHours,
        merchantReturnWindowHours: deps.config?.merchantReturnWindowHours,
      },
      staffOrRes.id,
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.get('/api/orders/groups/:checkoutGroupId', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = getConsolidationGroupView(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        defaultParcelDeliveryFeeAgorot: deps.config?.defaultParcelDeliveryFeeAgorot,
      },
      userOrRes.id,
      userOrRes.role,
      c.req.param('checkoutGroupId'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);

    const isStaff = userOrRes.role === 'staff' || userOrRes.role === 'admin';
    const orderIds = res.orders.map((o) => o.id);
    const items =
      orderIds.length > 0
        ? deps.db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)).all()
        : [];

    return c.json({
      group: res.group,
      defaultParcelDeliveryFeeAgorot: res.defaultParcelDeliveryFeeAgorot,
      orders: res.orders.map((o) => {
        const ordItems = items.filter((it) => it.orderId === o.id);
        return isStaff ? toAdminOrderDto(o, ordItems) : toBuyerOrderDto(o, ordItems);
      }),
    });
  });

  app.post('/api/orders/groups/:checkoutGroupId/delay-choice', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = delayChoiceSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'اختيار غير صالح.' }, 400);
    }

    const res = applyBuyerDelayChoice(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        defaultParcelDeliveryFeeAgorot: deps.config?.defaultParcelDeliveryFeeAgorot,
      },
      userOrRes.id,
      c.req.param('checkoutGroupId'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/admin/orders/groups/:checkoutGroupId/check-reminders', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const res = checkCollectionReminders(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      c.req.param('checkoutGroupId'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/admin/orders/groups/:checkoutGroupId/extend-collection', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = extendCollectionSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات التمديد غير صالحة.' }, 400);
    }

    const res = extendCollectionWindow(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      c.req.param('checkoutGroupId'),
      parsed.data.extraDays,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/admin/orders/:id/dispute-hold', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = disputeHoldSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'سبب النزاع مطلوب.' }, 400);
    }

    const res = placeOrderDisputeHold(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      staffOrRes.id,
      staffOrRes.role,
      c.req.param('id'),
      parsed.data.reason,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/admin/orders/:id/full-refund', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = fullRefundSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'سبب الاسترداد مطلوب.' }, 400);
    }

    const res = await processFullOrderRefund(
      { db: deps.db, sqlite: deps.sqlite, cashProvider, now: deps.now },
      staffOrRes.id,
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.get('/api/seller/statement', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = getSellerStatementView(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        defaultBankTransferFeeAgorot: deps.config?.defaultBankTransferFeeAgorot,
      },
      userOrRes.id,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/seller/payout-method', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = payoutMethodSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'طريقة السحب غير صالحة.' }, 400);
    }
    if (deps.config?.pilotPayments === 'cash_only' && parsed.data.payoutMethod === 'bank_transfer') {
      return c.json({ error: 'التحويل البنكي غير متاح حالياً؛ الاستلام نقداً من المحل فقط.' }, 409);
    }

    return c.json(
      updateSellerPayoutMethod(
        {
          db: deps.db,
          sqlite: deps.sqlite,
          now: deps.now,
          defaultBankTransferFeeAgorot: deps.config?.defaultBankTransferFeeAgorot,
        },
        userOrRes.id,
        { payoutMethod: parsed.data.payoutMethod },
      ),
    );
  });

  app.get('/api/admin/settlements', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    return c.json(listAdminSettlements({ db: deps.db, sqlite: deps.sqlite, now: deps.now }));
  });

  app.post('/api/admin/settlements/run-weekly', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = runWeeklySettlementSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'معرف البائع مطلوب.' }, 400);
    }

    const res = runWeeklySettlement(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        defaultBankTransferFeeAgorot: deps.config?.defaultBankTransferFeeAgorot,
      },
      parsed.data.sellerId,
    );
    if (!res.ok) return c.json({ error: res.error, issues: res.issues }, res.status);
    return c.json(res, 201);
  });

  app.post('/api/admin/settlements/:id/mark-paid', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => ({}));
    const parsed = markSettlementPaidSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات الصرف غير صالحة.' }, 400);
    }

    const res = await markSettlementPaid(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        cashProvider,
        now: deps.now,
        defaultBankTransferFeeAgorot: deps.config?.defaultBankTransferFeeAgorot,
      },
      staffOrRes.id,
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error, issues: res.issues }, res.status);
    return c.json(res);
  });
}
