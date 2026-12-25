import type Database from 'better-sqlite3';
import type { ImageStorageProvider } from '../adapters/image-storage';
import type { PushDeliveryProvider } from '../adapters/web-push';
import type { AppDb } from '../db/connection';
import { describeError, logFailure } from '../error-log';
import { purgeExpiredAuth } from './auth-service';
import { sendDueCollectionReminders } from './collection-reminders';
import { archiveExpiredListings } from './inventory-service';
import { processNotificationQueue } from './notification-queue-service';
import { purgeOrphanPhotos } from './photo-maintenance';
import { dispatchPushForNotifications } from './push-subscription-service';
import { purgeExpiredRateLimits } from './rate-limit';

export interface MaintenanceDeps {
  db: AppDb;
  sqlite: Database.Database;
  imageStorage: ImageStorageProvider;
  pushProvider?: PushDeliveryProvider;
  uploadsDir?: string;
}

export interface MaintenanceResult {
  ranAt: string;
  expiredListings: number;
  purgedOrphanPhotos: number;
  purgedRateLimits: number;
  collectionReminders: number;
  notificationsDelivered: number;
}

export async function runMaintenance(
  deps: MaintenanceDeps,
  now = new Date(),
): Promise<MaintenanceResult> {
  purgeExpiredAuth(deps.sqlite, now);
  const purgedRateLimits = purgeExpiredRateLimits(deps.sqlite, now.getTime());
  const expiredListings = archiveExpiredListings(deps.sqlite, now.toISOString());
  // Before the queue, so the reminders leave with it.
  const collectionReminders = sendDueCollectionReminders(deps, now);
  const queueResult = processNotificationQueue(deps.sqlite, now);
  if (deps.pushProvider && queueResult.deliveredItems.length > 0) {
    await dispatchPushForNotifications(
      deps.sqlite,
      deps.pushProvider,
      queueResult.deliveredItems,
      now,
    ).catch((error: unknown) => logFailure('push_run_failed', describeError(error)));
  }
  const { purgedCount: purgedOrphanPhotos } = await purgeOrphanPhotos(
    deps.sqlite,
    deps.imageStorage,
    now,
    24,
    deps.uploadsDir,
  );
  return {
    ranAt: now.toISOString(),
    expiredListings,
    purgedOrphanPhotos,
    purgedRateLimits,
    collectionReminders,
    notificationsDelivered: queueResult.deliveredCount,
  };
}

/**
 * Triggers maintenance on incoming requests at most once per `minIntervalMs`
 * so serverless containers that sleep past setInterval still stay clean.
 */
export function createThrottledMaintenance(
  deps: MaintenanceDeps,
  minIntervalMs = 15 * 60 * 1000,
) {
  let lastRunMs = 0;
  let inFlight: Promise<MaintenanceResult> | null = null;

  return {
    maybeRun(now = new Date()): void {
      const nowMs = now.getTime();
      if (inFlight || nowMs - lastRunMs < minIntervalMs) return;
      lastRunMs = nowMs;
      inFlight = runMaintenance(deps, now)
        .catch((err) => {
          logFailure('maintenance_failed', describeError(err));
          return {
            ranAt: now.toISOString(),
            expiredListings: 0,
            purgedOrphanPhotos: 0,
            purgedRateLimits: 0,
            collectionReminders: 0,
            notificationsDelivered: 0,
          };
        })
        .finally(() => {
          inFlight = null;
        });
    },
  };
}
