import crypto from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import {
  computeBuyerReliabilitySummary,
  shouldCountAgainstBuyerReliability,
  type BuyerReliabilityEventType,
  type BuyerReliabilityFaultSource,
} from '../../domain/disputes/rules';
import { buyerReliabilityEvents, disputeCases } from '../db/dispute-schema';
import { orders, users } from '../db/schema';
import { type DisputeServiceDeps, type DisputeActor, isStaffActor } from './dispute-context';

export function recordBuyerReliabilityEvent(
  deps: DisputeServiceDeps,
  staff: DisputeActor,
  input: {
    buyerId: string;
    orderId?: string;
    disputeId?: string;
    eventType: BuyerReliabilityEventType;
    faultSource: BuyerReliabilityFaultSource;
    notesAr: string;
  },
) {
  if (!isStaffActor(staff)) {
    return {
      ok: false as const,
      status: 403 as const,
      error: 'تسجيل سجل الموثوقية الخاص مخصص لفريق الإدارة فقط.',
    };
  }

  const buyer = deps.db.select({ id: users.id }).from(users).where(eq(users.id, input.buyerId)).get();
  if (!buyer) {
    return { ok: false as const, status: 404 as const, error: 'حساب المشتري غير موجود.' };
  }

  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  if (input.orderId) {
    const order = deps.db.select().from(orders).where(eq(orders.id, input.orderId)).get();
    if (order?.buyerId !== input.buyerId) {
      return { ok: false as const, status: 400 as const, error: 'الطلب لا يخص هذا المشتري.' };
    }
  }
  if (input.disputeId) {
    const dispute = deps.db.select().from(disputeCases).where(eq(disputeCases.id, input.disputeId)).get();
    if (dispute?.buyerId !== input.buyerId || (input.orderId && dispute.orderId !== input.orderId)) {
      return { ok: false as const, status: 400 as const, error: 'القضية لا تطابق المشتري والطلب.' };
    }
  }
  const countsAgainstReliability = shouldCountAgainstBuyerReliability(input.eventType);
  const id = `bre_${crypto.randomUUID()}`;

  deps.db
    .insert(buyerReliabilityEvents)
    .values({
      id,
      buyerId: input.buyerId,
      orderId: input.orderId ?? null,
      disputeId: input.disputeId ?? null,
      eventType: input.eventType,
      faultSource: input.faultSource,
      countsAgainstReliability,
      notesAr: input.notesAr,
      recordedById: staff.id,
      createdAt: nowIso,
    })
    .run();

  const view = getBuyerReliabilityView(deps, input.buyerId);
  return {
    ok: true as const,
    eventId: id,
    countsAgainstReliability,
    reliability: view,
  };
}

export function getBuyerReliabilityView(deps: DisputeServiceDeps, buyerId: string) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const events = deps.db
    .select()
    .from(buyerReliabilityEvents)
    .where(eq(buyerReliabilityEvents.buyerId, buyerId))
    .orderBy(desc(buyerReliabilityEvents.createdAt))
    .all();

  const summary = computeBuyerReliabilitySummary(
    events.map((e) => ({
      eventType: e.eventType as BuyerReliabilityEventType,
      countsAgainstReliability: e.countsAgainstReliability,
      createdAt: e.createdAt,
    })),
    nowIso,
  );

  return {
    buyerId,
    isPrivate: true as const,
    summary,
    events: events.map((e) => ({
      id: e.id,
      orderId: e.orderId,
      disputeId: e.disputeId,
      eventType: e.eventType as BuyerReliabilityEventType,
      faultSource: e.faultSource as BuyerReliabilityFaultSource,
      countsAgainstReliability: e.countsAgainstReliability,
      notesAr: e.notesAr,
      createdAt: e.createdAt,
    })),
  };
}
