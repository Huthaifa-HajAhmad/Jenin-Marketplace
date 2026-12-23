import type Database from 'better-sqlite3';
import type { ImageStorageProvider } from '../adapters/image-storage';
import type { PushDeliveryProvider } from '../adapters/web-push';
import { purgeExpiredAuth } from './auth-service';
import { archiveExpiredListings } from './inventory-service';
import { processNotificationQueue } from './notification-queue-service';
import { purgeOrphanPhotos } from './photo-maintenance';
import { dispatchPushForNotifications } from './push-subscription-service';
import { purgeExpiredRateLimits } from './rate-limit';

export interface MaintenanceDeps {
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
  notificationsDelivered: number;
}

export async function runMaintenance(
  deps: MaintenanceDeps,
  now = new Date(),
): Promise<MaintenanceResult> {
  purgeExpiredAuth(deps.sqlite, now);
  const purgedRateLimits = purgeExpiredRateLimits(deps.sqlite, now.getTime());
  const expiredListings = archiveExpiredListings(deps.sqlite, now.toISOString());
  const queueResult = processNotificationQueue(deps.sqlite, now);
  if (deps.pushProvider && queueResult.deliveredItems.length > 0) {
    await dispatchPushForNotifications(
      deps.sqlite,
      deps.pushProvider,
      queueResult.deliveredItems,
      now,
    ).catch(() => undefined);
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
          console.error('[maintenance] background run failed:', err instanceof Error ? err.name : 'error');
          return {
            ranAt: now.toISOString(),
            expiredListings: 0,
            purgedOrphanPhotos: 0,
            purgedRateLimits: 0,
            notificationsDelivered: 0,
          };
        })
        .finally(() => {
          inFlight = null;
        });
    },
  };
}
