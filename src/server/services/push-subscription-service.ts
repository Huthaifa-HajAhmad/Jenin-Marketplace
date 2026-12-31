import { describeError, logFailure } from '../error-log';
import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { isAllowedPushEndpoint, type PushDeliveryProvider } from '../adapters/web-push';
import type { NotificationItemDto } from './notification-queue-service';

const MAX_SUBSCRIPTIONS_PER_USER = 10;

interface PushSubDbRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface UpsertPushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userAgent?: string | null;
}

export function upsertPushSubscription(
  sqlite: Database.Database,
  userId: string,
  input: UpsertPushSubscriptionInput,
  now = new Date(),
): { ok: true; id: string } | { ok: false; status: 400; error: string } {
  const endpoint = input.endpoint.trim();
  const parsedEndpoint = URL.parse(endpoint);
  const endpointHost = parsedEndpoint?.hostname.toLowerCase() ?? 'invalid';
  if (endpointHost.endsWith('.invalid')) {
    return {
      ok: false,
      status: 400,
      error: 'هذا المتصفح يعطّل خدمة الإشعارات الفورية. افتح الموقع في Chrome أو Safari أو Firefox لتفعيلها.',
    };
  }
  if (!isAllowedPushEndpoint(endpoint)) {
    logFailure('push.endpoint_rejected', new Error(`host=${endpointHost}`));
    return { ok: false, status: 400, error: 'رابط إشعارات الجهاز غير مدعوم أو غير آمن.' };
  }
  const p256dhBytes = Buffer.from(input.keys.p256dh, 'base64url');
  const authBytes = Buffer.from(input.keys.auth, 'base64url');
  if (p256dhBytes.length !== 65 || p256dhBytes[0] !== 0x04 || authBytes.length !== 16) {
    return { ok: false, status: 400, error: 'مفاتيح تشفير إشعارات الجهاز غير صالحة.' };
  }

  const nowIso = now.toISOString();
  const userAgent = input.userAgent?.trim().slice(0, 200) || null;
  const id = `psh_${crypto.randomUUID().slice(0, 12)}`;

  const saveTx = sqlite.transaction(() => {
    const existing = sqlite
      .prepare<[string], string>('SELECT id FROM push_subscriptions WHERE endpoint = ?')
      .pluck()
      .get(endpoint);
    if (existing) {
      sqlite
        .prepare(
          `UPDATE push_subscriptions
           SET user_id = ?, p256dh = ?, auth = ?, user_agent = ?, last_used_at = ?
           WHERE id = ?`,
        )
        .run(userId, input.keys.p256dh, input.keys.auth, userAgent, nowIso, existing);
      return existing;
    }

    sqlite
      .prepare(
        `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, userId, endpoint, input.keys.p256dh, input.keys.auth, userAgent, nowIso);

    // Keep at most MAX_SUBSCRIPTIONS_PER_USER newest devices per account.
    sqlite
      .prepare(
        `DELETE FROM push_subscriptions
         WHERE user_id = ? AND id NOT IN (
           SELECT id FROM push_subscriptions
           WHERE user_id = ?
           ORDER BY created_at DESC, rowid DESC
           LIMIT ?
         )`,
      )
      .run(userId, userId, MAX_SUBSCRIPTIONS_PER_USER);

    return id;
  });

  return { ok: true, id: saveTx.immediate() };
}

export function removePushSubscription(
  sqlite: Database.Database,
  userId: string,
  endpoint: string,
): { removed: boolean } {
  const res = sqlite
    .prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?')
    .run(userId, endpoint.trim());
  return { removed: res.changes > 0 };
}

export function countUserPushSubscriptions(sqlite: Database.Database, userId: string): number {
  return (
    sqlite
      .prepare<[string], number>('SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ?')
      .pluck()
      .get(userId) ?? 0
  );
}

export function hasUserPushSubscription(
  sqlite: Database.Database,
  userId: string,
  endpoint: string,
): boolean {
  const clean = endpoint.trim();
  if (!clean) return false;
  return Boolean(
    sqlite
      .prepare<[string, string], number>(
        'SELECT 1 FROM push_subscriptions WHERE user_id = ? AND endpoint = ? LIMIT 1',
      )
      .pluck()
      .get(userId, clean),
  );
}

/**
 * Push payloads are RFC 8291 encrypted in transit and carry `lockScreenTitleAr` /
 * `lockScreenBodyAr`, honoring the user's `lockScreenPrivateMode` preference
 * (redacted by default; if the user turns private mode off, non-donation/non-security
 * categories use regular copy on their lock screen).
 */
export async function dispatchPushForNotifications(
  sqlite: Database.Database,
  pushProvider: PushDeliveryProvider,
  items: ReadonlyArray<NotificationItemDto & { recipientUserId?: string }>,
  now = new Date(),
): Promise<{ attempted: number; sent: number; pruned: number }> {
  let attempted = 0;
  let sent = 0;
  let pruned = 0;
  const failures: object[] = [];
  const nowIso = now.toISOString();

  for (const item of items) {
    const recipientId =
      item.recipientUserId ??
      sqlite
        .prepare<[string], string>('SELECT recipient_user_id FROM notification_events WHERE id = ?')
        .pluck()
        .get(item.id);
    if (!recipientId) continue;

    const subs = sqlite
      .prepare<[string], PushSubDbRow>(
        'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?',
      )
      .all(recipientId);
    if (subs.length === 0) continue;

    const safeUrl = item.actionPath && item.actionPath.startsWith('/') ? item.actionPath : '/notifications';
    const payload = {
      title: item.lockScreenTitleAr,
      body: item.lockScreenBodyAr,
      url: safeUrl,
      tag: item.id,
    };

    const results = await Promise.allSettled(
      subs.map(async (sub) => ({ sub, result: await pushProvider.send(sub, payload) })),
    );
    for (const outcome of results) {
      attempted += 1;
      if (outcome.status !== 'fulfilled') {
        failures.push(describeError(outcome.reason));
        continue;
      }
      const { sub, result } = outcome.value;
      if (result.ok) {
        sent += 1;
        sqlite
          .prepare('UPDATE push_subscriptions SET last_used_at = ? WHERE id = ?')
          .run(nowIso, sub.id);
      } else if (result.gone) {
        const res = sqlite.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
        pruned += res.changes;
      } else {
        failures.push({ status: result.status ?? 'no_answer' });
      }
    }
  }

  // People still see the notification inside the app, so a failed push is logged and not tried again.
  if (failures.length > 0) logFailure('push_failed', { attempted, failed: failures.length, first: failures[0] });
  return { attempted, sent, pruned };
}
