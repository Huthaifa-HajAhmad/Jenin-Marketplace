import type Database from 'better-sqlite3';
import type { PushDeliveryProvider } from '../adapters/web-push';
import { describeError, logFailure } from '../error-log';
import { processNotificationQueue } from './notification-queue-service';
import { dispatchPushForNotifications } from './push-subscription-service';

/**
 * Moves waiting notifications to the inbox and pushes them to subscribed devices.
 * Without a user id it does this for everyone. The push itself runs in the
 * background, so a slow push service never delays the answer to the request.
 */
export function deliverQueuedNotifications(
  deps: { sqlite: Database.Database; pushProvider?: PushDeliveryProvider },
  now: Date,
  userId?: string,
): void {
  const { deliveredItems } = processNotificationQueue(deps.sqlite, now, userId);
  if (!deps.pushProvider || deliveredItems.length === 0) return;
  void dispatchPushForNotifications(deps.sqlite, deps.pushProvider, deliveredItems, now)
    .catch((error: unknown) => logFailure('push_run_failed', describeError(error)));
}
