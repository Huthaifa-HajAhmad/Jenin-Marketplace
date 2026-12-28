import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { and, asc, desc, eq, or } from 'drizzle-orm';
import {
  DEFAULT_ACCEPTED_OFFER_CHECKOUT_HOURS,
  OFFER_EXPIRY_HOURS,
} from '../../domain/inventory/rules';
import { inspectChatMessage } from '../../domain/messaging/contact-filter';
import type { SellerChannel } from '../../domain/pricing/fees';
import type { ThreadSummary } from '../../shared/contracts/api';
import type { AppDb } from '../db/connection';
import {
  blockedMessageAttempts,
  listingVariants,
  listings,
  messages,
  offers,
  threads,
  users,
} from '../db/schema';
import { notifyOfferCreated, notifyOfferResponded } from './offer-notifications';

export interface MessagingOffersDeps {
  db: AppDb;
  sqlite: Database.Database;
  now?: () => Date;
  acceptedOfferCheckoutHours?: number;
}

export function sendThreadMessage(
  deps: MessagingOffersDeps,
  senderId: string,
  listingId: string,
  params: { threadId?: string; kind: 'structured' | 'text'; bodyAr: string },
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const listing = deps.db.select().from(listings).where(eq(listings.id, listingId)).get();
  if (!listing || listing.listingType === 'donation') {
    return { ok: false as const, status: 404 as const, error: 'الإعلان غير موجود.' };
  }

  const inspection = inspectChatMessage(params.bodyAr);
  if (!inspection.allowed) {
    deps.db
      .insert(blockedMessageAttempts)
      .values({
        id: `blk_${crypto.randomUUID()}`,
        listingId,
        userId: senderId,
        matchedCategory: inspection.matchedCategory ?? 'off_platform',
        createdAt: nowIso,
      })
      .run();

    return {
      ok: false as const,
      status: 400 as const,
      error: inspection.warningAr ?? 'الرسالة مخالفة لسياسة التواصل.',
      blockedCategory: inspection.matchedCategory,
    };
  }

  let thread = params.threadId
    ? deps.db.select().from(threads).where(eq(threads.id, params.threadId)).get()
    : deps.db
        .select()
        .from(threads)
        .where(and(eq(threads.listingId, listingId), eq(threads.buyerId, senderId)))
        .get();

  if (thread) {
    if (thread.listingId !== listingId) {
      return { ok: false as const, status: 400 as const, error: 'المحادثة لا تتبع لهذا الإعلان.' };
    }
    if (thread.buyerId !== senderId && thread.sellerId !== senderId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية الإرسال في هذه المحادثة.' };
    }
  } else {
    if (listing.sellerId === senderId) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'حدد محادثة مشتري قائمة للرد عليها.',
      };
    }
    if (listing.moderationStatus !== 'active') {
      return { ok: false as const, status: 404 as const, error: 'الإعلان غير منشور.' };
    }

    const threadId = `thr_${crypto.randomUUID()}`;
    deps.db
      .insert(threads)
      .values({
        id: threadId,
        listingId,
        buyerId: senderId,
        sellerId: listing.sellerId,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();
    thread = deps.db.select().from(threads).where(eq(threads.id, threadId)).get()!;
  }

  const messageId = `msg_${crypto.randomUUID()}`;
  deps.db
    .insert(messages)
    .values({
      id: messageId,
      threadId: thread.id,
      senderId,
      kind: params.kind,
      bodyAr: params.bodyAr.trim(),
      createdAt: nowIso,
    })
    .run();

  deps.db.update(threads).set({ updatedAt: nowIso }).where(eq(threads.id, thread.id)).run();

  const message = deps.db.select().from(messages).where(eq(messages.id, messageId)).get()!;
  return { ok: true as const, threadId: thread.id, message };
}

export function listUserThreads(
  deps: MessagingOffersDeps,
  userId: string,
  listingId?: string,
): ThreadSummary[] {
  const args: unknown[] = [userId, userId, userId];
  let listingFilter = '';
  if (listingId && listingId.trim()) {
    listingFilter = 'AND t.listing_id = ?';
    args.push(listingId.trim());
  }

  const rows = deps.sqlite
    .prepare(
      `SELECT
        t.id,
        t.listing_id AS listingId,
        l.title_ar AS listingTitleAr,
        l.seller_channel AS listingChannel,
        t.buyer_id AS buyerId,
        t.seller_id AS sellerId,
        t.updated_at AS updatedAt,
        b.alias_name AS buyerAlias,
        s.alias_name AS sellerAlias,
        s.shop_name AS sellerShopName,
        s.is_approved_merchant AS sellerIsApprovedMerchant,
        (
          SELECT p.thumb_key FROM listing_photos p
          WHERE p.listing_id = l.id
          ORDER BY p.sort_order ASC, p.created_at ASC
          LIMIT 1
        ) AS listingThumbKey,
        (
          SELECT m.body_ar FROM messages m
          WHERE m.thread_id = t.id
          ORDER BY m.created_at DESC, m.rowid DESC
          LIMIT 1
        ) AS lastMessageBody,
        (
          SELECT m.created_at FROM messages m
          WHERE m.thread_id = t.id
          ORDER BY m.created_at DESC, m.rowid DESC
          LIMIT 1
        ) AS lastMessageAt,
        (
          SELECT COUNT(*) FROM messages m
          WHERE m.thread_id = t.id
        ) AS messageCount,
        (
          SELECT COUNT(*) FROM notification_events n
          WHERE n.recipient_user_id = ? AND n.category = 'messages' AND n.entity_id = t.id
            AND n.delivery_status != 'suppressed' AND n.read_at IS NULL
        ) AS unreadCount
       FROM threads t
       INNER JOIN listings l ON l.id = t.listing_id
       INNER JOIN users b ON b.id = t.buyer_id
       INNER JOIN users s ON s.id = t.seller_id
       WHERE (t.buyer_id = ? OR t.seller_id = ?) ${listingFilter}
       ORDER BY COALESCE(lastMessageAt, t.updated_at) DESC`,
    )
    .all(...args) as Array<{
    id: string;
    listingId: string;
    listingTitleAr: string;
    listingChannel: SellerChannel;
    buyerId: string;
    sellerId: string;
    updatedAt: string;
    buyerAlias: string;
    sellerAlias: string;
    sellerShopName: string | null;
    sellerIsApprovedMerchant: number;
    listingThumbKey: string | null;
    lastMessageBody: string | null;
    lastMessageAt: string | null;
    messageCount: number;
    unreadCount: number;
  }>;

  return rows.map((r) => {
    const viewerRole: 'buyer' | 'seller' = r.buyerId === userId ? 'buyer' : 'seller';
    const counterpartyAlias =
      viewerRole === 'buyer'
        ? r.listingChannel === 'merchant' && r.sellerIsApprovedMerchant && r.sellerShopName
          ? r.sellerShopName
          : r.sellerAlias
        : r.buyerAlias;

    return {
      id: r.id,
      listingId: r.listingId,
      listingTitle: r.listingTitleAr,
      listingTitleAr: r.listingTitleAr,
      listingThumbUrl: r.listingThumbKey ? `/uploads/${r.listingThumbKey}` : null,
      listingChannel: r.listingChannel,
      buyerId: r.buyerId,
      sellerId: r.sellerId,
      counterpartyAlias,
      viewerRole,
      lastMessageBody: r.lastMessageBody,
      lastMessageAt: r.lastMessageAt,
      messageCount: r.messageCount,
      unreadCount: r.unreadCount,
      updatedAt: r.updatedAt,
    };
  });
}

export function getThreadMessages(
  deps: MessagingOffersDeps,
  userId: string,
  role: string,
  threadId: string,
) {
  const thread = deps.db.select().from(threads).where(eq(threads.id, threadId)).get();
  if (!thread) {
    return { ok: false as const, status: 404 as const, error: 'المحادثة غير موجودة.' };
  }

  const isStaff = role === 'staff' || role === 'admin';
  if (!isStaff && thread.buyerId !== userId && thread.sellerId !== userId) {
    return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية قراءة هذه المحادثة.' };
  }

  const list = deps.db
    .select({
      id: messages.id,
      senderId: messages.senderId,
      senderAlias: users.aliasName,
      kind: messages.kind,
      bodyAr: messages.bodyAr,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .innerJoin(users, eq(messages.senderId, users.id))
    .where(eq(messages.threadId, threadId))
    .orderBy(asc(messages.createdAt))
    .all();

  return { ok: true as const, thread, messages: list };
}

export function createOffer(
  deps: MessagingOffersDeps,
  buyerId: string,
  listingId: string,
  params: { variantId: string; offeredPriceAgorot: number },
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const listing = deps.db.select().from(listings).where(eq(listings.id, listingId)).get();
  if (!listing || listing.moderationStatus !== 'active' || listing.expiresAt <= nowIso) {
    return { ok: false as const, status: 404 as const, error: 'الإعلان غير متاح حالياً.' };
  }
  if (listing.listingType === 'donation') {
    return { ok: false as const, status: 400 as const, error: 'التبرعات مجانية ولا تقبل عروضاً سعرية.' };
  }
  if (!listing.isNegotiable) {
    return { ok: false as const, status: 400 as const, error: 'سعر هذه القطعة ثابت وغير قابل للتفاوض.' };
  }
  if (listing.sellerId === buyerId) {
    return { ok: false as const, status: 400 as const, error: 'لا يمكنك تقديم عرض على قطعتك.' };
  }

  const variant = deps.db.select().from(listingVariants).where(eq(listingVariants.id, params.variantId)).get();
  if (!variant || variant.listingId !== listingId) {
    return { ok: false as const, status: 404 as const, error: 'المقاس المحدد غير موجود.' };
  }

  const expiresAt = new Date(now.getTime() + OFFER_EXPIRY_HOURS * 60 * 60 * 1000).toISOString();
  const offerId = `ofr_${crypto.randomUUID()}`;

  // Reject silently below privateMinPriceAgorot without leaking the floor value
  const belowPrivateMin =
    listing.privateMinPriceAgorot !== null && params.offeredPriceAgorot < listing.privateMinPriceAgorot;

  deps.db
    .insert(offers)
    .values({
      id: offerId,
      listingId,
      variantId: variant.id,
      buyerId,
      sellerId: listing.sellerId,
      offeredPriceAgorot: params.offeredPriceAgorot,
      counterPriceAgorot: null,
      agreedPriceAgorot: null,
      turn: 'seller',
      status: belowPrivateMin ? 'rejected' : 'pending',
      expiresAt,
      acceptedCheckoutExpiresAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .run();

  const offer = deps.db.select().from(offers).where(eq(offers.id, offerId)).get()!;
  notifyOfferCreated(deps.sqlite, offer, listing.titleAr, now);
  return {
    ok: true as const,
    offer,
    noteAr: belowPrivateMin
      ? 'تم رفض العرض تلقائياً لأنه لا يوافق توقع البائع. يمكنك تقديم عرض أعلى.'
      : 'تم إرسال عرضك لمدة 24 ساعة بانتظار رد البائع.',
  };
}

export function respondToOffer(
  deps: MessagingOffersDeps,
  actorId: string,
  offerId: string,
  params: { action: 'accept' | 'reject' | 'counter'; counterPriceAgorot?: number },
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const offer = deps.db.select().from(offers).where(eq(offers.id, offerId)).get();
  if (!offer) {
    return { ok: false as const, status: 404 as const, error: 'العرض غير موجود.' };
  }

  if (offer.expiresAt <= nowIso && (offer.status === 'pending' || offer.status === 'countered')) {
    deps.db
      .update(offers)
      .set({ status: 'expired', updatedAt: nowIso })
      .where(eq(offers.id, offer.id))
      .run();
    return { ok: false as const, status: 410 as const, error: 'انتهت صلاحية هذا العرض (24 ساعة).' };
  }

  if (offer.status !== 'pending' && offer.status !== 'countered') {
    return { ok: false as const, status: 409 as const, error: 'العرض لم يعد نشطاً.' };
  }

  const expectedActorId = offer.turn === 'seller' ? offer.sellerId : offer.buyerId;
  if (actorId !== expectedActorId) {
    return { ok: false as const, status: 403 as const, error: 'ليس دورك للرد على هذا العرض.' };
  }

  if (params.action === 'reject') {
    deps.db
      .update(offers)
      .set({ status: 'rejected', updatedAt: nowIso })
      .where(eq(offers.id, offer.id))
      .run();
    notifyOfferResponded(deps.sqlite, { offer, actorId, action: params.action, now });
  return { ok: true as const, offer: deps.db.select().from(offers).where(eq(offers.id, offer.id)).get()! };
  }

  if (params.action === 'counter') {
    if (!params.counterPriceAgorot || params.counterPriceAgorot <= 0) {
      return { ok: false as const, status: 400 as const, error: 'يرجى تحديد السعر المقابل.' };
    }
    const nextExpires = new Date(now.getTime() + OFFER_EXPIRY_HOURS * 60 * 60 * 1000).toISOString();
    deps.db
      .update(offers)
      .set({
        counterPriceAgorot: params.counterPriceAgorot,
        turn: offer.turn === 'seller' ? 'buyer' : 'seller',
        status: 'countered',
        expiresAt: nextExpires,
        updatedAt: nowIso,
      })
      .where(eq(offers.id, offer.id))
      .run();
    notifyOfferResponded(deps.sqlite, { offer, actorId, action: params.action, now });
  return { ok: true as const, offer: deps.db.select().from(offers).where(eq(offers.id, offer.id)).get()! };
  }

  // accept
  const agreedPriceAgorot =
    offer.status === 'countered' && offer.counterPriceAgorot !== null
      ? offer.counterPriceAgorot
      : offer.offeredPriceAgorot;

  const checkoutHours = deps.acceptedOfferCheckoutHours ?? DEFAULT_ACCEPTED_OFFER_CHECKOUT_HOURS;
  const acceptedCheckoutExpiresAt = new Date(now.getTime() + checkoutHours * 60 * 60 * 1000).toISOString();

  deps.db
    .update(offers)
    .set({
      agreedPriceAgorot,
      status: 'accepted',
      acceptedCheckoutExpiresAt,
      updatedAt: nowIso,
    })
    .where(eq(offers.id, offer.id))
    .run();

  notifyOfferResponded(deps.sqlite, { offer, actorId, action: params.action, now });
  return { ok: true as const, offer: deps.db.select().from(offers).where(eq(offers.id, offer.id)).get()! };
}

export function listUserOffers(deps: MessagingOffersDeps, userId: string) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  deps.sqlite.prepare(
    `UPDATE offers SET status = 'expired', updated_at = ?
     WHERE (status IN ('pending', 'countered') AND expires_at <= ?)
        OR (status = 'accepted' AND consumed_at IS NULL AND accepted_checkout_expires_at IS NOT NULL
            AND accepted_checkout_expires_at <= ? AND NOT EXISTS (
              SELECT 1 FROM checkout_sessions cs WHERE cs.buyer_id = offers.buyer_id
                AND cs.status = 'active' AND cs.expires_at > ?
                AND instr(cs.items_snapshot_json, '"' || offers.id || '"') > 0))`,
  ).run(nowIso, nowIso, nowIso, nowIso);
  return deps.db
    .select({
      id: offers.id, listingId: offers.listingId, listingTitle: listings.titleAr, variantId: offers.variantId,
      sizeLabel: listingVariants.sizeLabel, buyerId: offers.buyerId, sellerId: offers.sellerId,
      offeredPriceAgorot: offers.offeredPriceAgorot, counterPriceAgorot: offers.counterPriceAgorot,
      agreedPriceAgorot: offers.agreedPriceAgorot, turn: offers.turn, status: offers.status,
      expiresAt: offers.expiresAt, acceptedCheckoutExpiresAt: offers.acceptedCheckoutExpiresAt,
      consumedAt: offers.consumedAt, createdAt: offers.createdAt,
    })
    .from(offers)
    .innerJoin(listings, eq(offers.listingId, listings.id))
    .innerJoin(listingVariants, eq(offers.variantId, listingVariants.id))
    .where(or(eq(offers.buyerId, userId), eq(offers.sellerId, userId)))
    .orderBy(desc(offers.createdAt))
    .all();
}
