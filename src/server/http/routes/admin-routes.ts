import type { Hono } from 'hono';
import type { NavCountsResponse } from '../../../shared/contracts/api';
import { processNotificationQueue } from '../../services/notification-queue-service';
import { dispatchPushForNotifications } from '../../services/push-subscription-service';
import { getAuthenticatedUser, type AppDependencies } from '../context';
import { scalarCount } from './admin-helpers';
import { registerAdminModerationRoutes } from './admin-moderation-routes';
import { registerAdminPilotOpsRoutes } from './admin-pilot-ops-routes';

export function registerAdminRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/nav-counts', (c) => {
    const user = getAuthenticatedUser(c, deps);
    if (!user) {
      return c.json({ error: 'يرجى تسجيل الدخول أولاً.' }, 401);
    }
    if (!user.phoneVerified || !user.isAdultConfirmed) {
      return c.json(
        {
          error: 'توثيق رقم الهاتف (+970 / +972) وتأكيد العمر 18+ مطلوبان لإتمام هذه العملية.',
          code: 'PHONE_VERIFICATION_REQUIRED',
        },
        403,
      );
    }
    const now = (deps.now ?? (() => new Date()))();
    const nowIso = now.toISOString();
    const queued = processNotificationQueue(deps.sqlite, now, user.id);
    if (deps.pushProvider && queued.deliveredItems.length > 0) {
      void dispatchPushForNotifications(deps.sqlite, deps.pushProvider, queued.deliveredItems, now).catch(
        () => undefined,
      );
    }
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
      const pendingPhoneRequests = scalarCount(
        deps.sqlite,
        'SELECT COUNT(*) FROM otp_challenges WHERE staff_confirmed = 0 AND consumed_at IS NULL AND expires_at > ?',
        nowIso,
      );
      const ordersAtHub = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM orders WHERE custody_status = 'at_hub' AND status NOT IN ('completed', 'cancelled')",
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
          openDisputes +
          pendingPhoneRequests +
          ordersAtHub,
      };
    }

    const payload: NavCountsResponse = {
      unreadNotifications,
      cartItems,
      unreadMessages,
      admin,
    };
    return c.json(payload);
  });
  registerAdminModerationRoutes(app, deps);
  registerAdminPilotOpsRoutes(app, deps);
}
