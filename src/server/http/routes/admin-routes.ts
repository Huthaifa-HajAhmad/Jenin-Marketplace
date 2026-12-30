import type { Hono } from 'hono';
import type { NavCountsResponse } from '../../../shared/contracts/api';
import { deliverQueuedNotifications } from '../../services/notification-delivery';
import { listPendingPhoneRequests } from '../../services/staff-confirmation';
import { getAuthenticatedUser, isVerifiedAccount, type AppDependencies } from '../context';
import { scalarCount } from './admin-helpers';
import { registerAdminModerationRoutes } from './admin-moderation-routes';
import { registerAdminPilotOpsRoutes } from './admin-pilot-ops-routes';

export function registerAdminRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/nav-counts', (c) => {
    const user = getAuthenticatedUser(c, deps);
    if (!user) {
      return c.json({ error: 'يرجى تسجيل الدخول أولاً.' }, 401);
    }
    if (!isVerifiedAccount(deps.sqlite, user) || !user.isAdultConfirmed) {
      return c.json(
        {
          error: 'توثيق رقم الهاتف (+970 / +972) وتأكيد العمر 18+ مطلوبان لإتمام هذه العملية.',
          code: 'PHONE_VERIFICATION_REQUIRED',
        },
        403,
      );
    }
    const now = (deps.now ?? (() => new Date()))();
    deliverQueuedNotifications(deps, now, user.id);
    const unreadNotifications = scalarCount(
      deps.sqlite,
      `SELECT COUNT(*) FROM notification_events
       WHERE recipient_user_id = ? AND delivery_status = 'delivered' AND read_at IS NULL`,
      user.id,
    );
    const cartItems = scalarCount(
      deps.sqlite,
      'SELECT COALESCE(SUM(quantity), 0) FROM cart_items WHERE user_id = ?',
      user.id,
    );
    const unreadMessages = scalarCount(
      deps.sqlite,
      `SELECT COUNT(*) FROM notification_events
       WHERE recipient_user_id = ? AND category = 'messages' AND delivery_status = 'delivered' AND read_at IS NULL`,
      user.id,
    );
    const nowIso = now.toISOString();
    const buyerInspectionsReady = scalarCount(
      deps.sqlite,
      `SELECT COUNT(*) FROM inspection_requests
       WHERE requester_id = ? AND status = 'report_ready' AND (decision_expires_at IS NULL OR decision_expires_at > ?)`,
      user.id,
      nowIso,
    );
    const buyerOffersReady = scalarCount(
      deps.sqlite,
      `SELECT COUNT(*) FROM offers
       WHERE buyer_id = ? AND (
         (status = 'countered' AND turn = 'buyer' AND expires_at > ?)
         OR (status = 'accepted' AND consumed_at IS NULL AND (accepted_checkout_expires_at IS NULL OR accepted_checkout_expires_at > ?))
       )`,
      user.id,
      nowIso,
      nowIso,
    );
    const buyerDelayedOrders = scalarCount(
      deps.sqlite,
      `SELECT COUNT(DISTINCT o.checkout_group_id) FROM orders o
       WHERE o.buyer_id = ? AND o.status NOT IN ('completed', 'cancelled')
         AND o.checkout_group_id IN (
           SELECT checkout_group_id FROM consolidation_groups
           WHERE buyer_id = ? AND status = 'delayed_buyer_choice'
         )`,
      user.id,
      user.id,
    );
    const buyerActionable = buyerInspectionsReady + buyerOffersReady + buyerDelayedOrders;

    let admin: NavCountsResponse['admin'] = null;
    if (user.role === 'staff' || user.role === 'admin') {
      const pendingListings = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM listings WHERE moderation_status = 'pending_review'",
      );
      const pendingMerchants = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM users WHERE merchant_application_status = 'pending'",
      );
      const pendingReports = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM listing_reports WHERE status = 'open'",
      );
      const pendingPayments = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM financial_operations WHERE status = 'failed' OR (status = 'pending' AND error_text IS NOT NULL)",
      );
      const openDisputes = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM dispute_cases WHERE status IN ('open_awaiting_response', 'responded_under_review', 'appealed')",
      );
      const pendingPhoneRequests = listPendingPhoneRequests(deps.sqlite, now).length;
      const ordersAtHub = scalarCount(
        deps.sqlite,
        `SELECT COUNT(*) FROM orders
         WHERE status NOT IN ('completed', 'cancelled')
           AND (
             custody_status IN ('at_hub', 'dispatched_courier')
             OR (fulfillment_method = 'direct_courier' AND status = 'ready_for_handover')
           )`,
      );
      admin = {
        pendingListings,
        pendingMerchants,
        pendingReports,
        pendingPayments,
        openDisputes,
        pendingPhoneRequests,
        ordersAtHub,
        totalActionable:
          pendingListings +
          pendingMerchants +
          pendingReports +
          pendingPayments +
          pendingPhoneRequests +
          ordersAtHub,
      };
    }

    const payload: NavCountsResponse = {
      unreadNotifications,
      cartItems,
      unreadMessages,
      buyerActionable,
      admin,
    };
    return c.json(payload);
  });
  registerAdminModerationRoutes(app, deps);
  registerAdminPilotOpsRoutes(app, deps);
}
