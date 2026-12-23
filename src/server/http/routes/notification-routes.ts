import type { Hono } from 'hono';
import { z } from 'zod';
import { wholeNumber } from '../../../shared/contracts/zod3-behaviour';
import {
  addFavorite,
  createSavedSearch,
  deleteSavedSearch,
  evaluateSavedSearchMatches,
  isListingFavorited,
  listSavedSearches,
  listUserFavorites,
  removeFavorite,
  updateSavedSearch,
} from '../../services/discovery-alerts-service';
import {
  getNotificationPreferences,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  processNotificationQueue,
  updateNotificationPreferences,
} from '../../services/notification-queue-service';
import {
  countUserPushSubscriptions,
  dispatchPushForNotifications,
  hasUserPushSubscription,
  removePushSubscription,
  upsertPushSubscription,
} from '../../services/push-subscription-service';
import { requireVerifiedPhone, type AppDependencies } from '../context';

const preferencesSchema = z.object({
  ordersEnabled: z.boolean().optional(),
  messagesEnabled: z.boolean().optional(),
  payoutsEnabled: z.boolean().optional(),
  disputesEnabled: z.boolean().optional(),
  discoveryEnabled: z.boolean().optional(),
  donationsEnabled: z.boolean().optional(),
  quietHoursEnabled: z.boolean().optional(),
  quietStartMinutes: wholeNumber().min(0).max(1439).optional(),
  quietEndMinutes: wholeNumber().min(0).max(1439).optional(),
  lockScreenPrivateMode: z.boolean().optional(),
  digestMode: z.enum(['instant', 'daily']).optional(),
});

const createSavedSearchSchema = z
  .object({
    labelAr: z.string().trim().max(120).optional(),
    queryText: z.string().trim().max(120).optional(),
    category: z.string().trim().max(40).optional(),
    sellerChannel: z.enum(['personal', 'merchant']).optional(),
    condition: z.string().trim().max(40).optional(),
    area: z.string().trim().max(60).optional(),
    sizeLabel: z.string().trim().max(24).optional(),
    minPriceAgorot: wholeNumber().min(0).max(10_000_000).optional(),
    maxPriceAgorot: wholeNumber().min(100).max(10_000_000).optional(),
    inspectedOnly: z.boolean().optional(),
    negotiableOnly: z.boolean().optional(),
  })
  .refine(
    (v) =>
      Boolean(
        v.queryText ||
          (v.category && v.category !== 'all') ||
          v.area ||
          v.sizeLabel ||
          v.maxPriceAgorot ||
          v.minPriceAgorot,
      ),
    { message: 'يرجى تحديد كلمة بحث أو خيار تصفية واحد على الأقل لحفظ البحث.' },
  );

const updateSavedSearchSchema = z.object({
  isActive: z.boolean().optional(),
  labelAr: z.string().trim().min(1).max(120).optional(),
});

const readAllSchema = z.object({
  category: z.string().trim().optional(),
});

const pushSubscriptionSchema = z.object({
  endpoint: z.string().trim().url().max(2000),
  keys: z.object({
    p256dh: z.string().trim().min(40).max(200),
    auth: z.string().trim().min(16).max(100),
  }),
});

const pushUnsubscribeSchema = z.object({
  endpoint: z.string().trim().url().max(2000),
});

export function registerNotificationRoutes(app: Hono, deps: AppDependencies): void {
  const nowFn = () => (deps.now ?? (() => new Date()))();

  app.get('/api/notifications', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const now = nowFn();
    evaluateSavedSearchMatches(deps.sqlite, now, { userId: userOrRes.id });
    const queued = processNotificationQueue(deps.sqlite, now, userOrRes.id);
    if (deps.pushProvider && queued.deliveredItems.length > 0) {
      void dispatchPushForNotifications(deps.sqlite, deps.pushProvider, queued.deliveredItems, now).catch(
        () => undefined,
      );
    }

    const category = c.req.query('category') ?? undefined;
    const unreadOnly = c.req.query('unreadOnly') === 'true';
    const includeDeferred = c.req.query('includeDeferred') === 'true';
    const limitRaw = c.req.query('limit');
    const limit = limitRaw ? Number.parseInt(limitRaw, 10) : undefined;

    return c.json(
      listUserNotifications(deps.sqlite, userOrRes.id, {
        category,
        unreadOnly,
        includeDeferred,
        limit: Number.isFinite(limit) ? limit : undefined,
      }),
    );
  });

  app.post('/api/notifications/:id/read', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = markNotificationRead(deps.sqlite, userOrRes.id, c.req.param('id'), nowFn());
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/notifications/read-all', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => ({}));
    const parsed = readAllSchema.safeParse(raw ?? {});
    const category = parsed.success ? parsed.data.category : undefined;
    return c.json(markAllNotificationsRead(deps.sqlite, userOrRes.id, category, nowFn()));
  });

  app.get('/api/notifications/preferences', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    return c.json({ preferences: getNotificationPreferences(deps.sqlite, userOrRes.id) });
  });

  app.put('/api/notifications/preferences', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = preferencesSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'تفضيلات الإشعارات غير صالحة.' }, 400);
    }

    const preferences = updateNotificationPreferences(deps.sqlite, userOrRes.id, parsed.data, nowFn());
    return c.json({ preferences });
  });

  app.get('/api/saved-searches', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    return c.json({ items: listSavedSearches(deps.sqlite, userOrRes.id, nowFn()) });
  });

  app.post('/api/saved-searches', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = createSavedSearchSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات البحث المحفوظ غير صالحة.' }, 400);
    }

    const savedSearch = createSavedSearch(deps.sqlite, userOrRes.id, parsed.data, nowFn());
    return c.json({ savedSearch }, 201);
  });

  app.patch('/api/saved-searches/:id', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = updateSavedSearchSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات التحديث غير صالحة.' }, 400);
    }

    const res = updateSavedSearch(deps.sqlite, userOrRes.id, c.req.param('id'), parsed.data, nowFn());
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.delete('/api/saved-searches/:id', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = deleteSavedSearch(deps.sqlite, userOrRes.id, c.req.param('id'));
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ ok: true });
  });

  app.post('/api/saved-searches/:id/check', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const searchId = c.req.param('id');
    const existing = listSavedSearches(deps.sqlite, userOrRes.id, nowFn()).find((s) => s.id === searchId);
    if (!existing) {
      return c.json({ error: 'البحث المحفوظ غير موجود.' }, 404);
    }

    const now = nowFn();
    const matchRes = evaluateSavedSearchMatches(deps.sqlite, now, {
      userId: userOrRes.id,
      savedSearchId: searchId,
    });
    const queued = processNotificationQueue(deps.sqlite, now, userOrRes.id);
    if (deps.pushProvider && queued.deliveredItems.length > 0) {
      void dispatchPushForNotifications(deps.sqlite, deps.pushProvider, queued.deliveredItems, now).catch(
        () => undefined,
      );
    }
    return c.json(matchRes);
  });

  app.get('/api/notifications/push-config', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const enabled = Boolean(deps.config?.vapidPublicKey && deps.pushProvider);
    const endpoint = c.req.query('endpoint')?.trim() ?? '';
    return c.json({
      enabled,
      publicKey: enabled ? deps.config!.vapidPublicKey! : null,
      subscribedCount: countUserPushSubscriptions(deps.sqlite, userOrRes.id),
      isCurrentDeviceSubscribed:
        enabled && endpoint ? hasUserPushSubscription(deps.sqlite, userOrRes.id, endpoint) : false,
    });
  });

  app.post('/api/notifications/push-subscriptions', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const raw = await c.req.json().catch(() => null);
    const parsed = pushSubscriptionSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'بيانات اشتراك إشعارات الجهاز غير صالحة.' }, 400);
    }
    const res = upsertPushSubscription(
      deps.sqlite,
      userOrRes.id,
      { ...parsed.data, userAgent: c.req.header('user-agent') ?? null },
      nowFn(),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ ok: true, id: res.id }, 201);
  });

  app.delete('/api/notifications/push-subscriptions', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const raw = await c.req.json().catch(() => null);
    const parsed = pushUnsubscribeSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'رابط الاشتراك غير صالح.' }, 400);
    }
    return c.json(removePushSubscription(deps.sqlite, userOrRes.id, parsed.data.endpoint));
  });

  app.get('/api/favorites', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    return c.json({ items: listUserFavorites(deps.sqlite, userOrRes.id, nowFn()) });
  });

  app.get('/api/favorites/:listingId/status', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    return c.json({ isFavorited: isListingFavorited(deps.sqlite, userOrRes.id, c.req.param('listingId')) });
  });

  app.post('/api/favorites/:listingId', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = addFavorite(deps.sqlite, userOrRes.id, c.req.param('listingId'), nowFn());
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res, 201);
  });

  app.delete('/api/favorites/:listingId', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    return c.json(removeFavorite(deps.sqlite, userOrRes.id, c.req.param('listingId')));
  });
}
