import crypto from 'node:crypto';
import fs from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import type { PushDeliveryProvider } from '../../src/server/adapters/web-push';
import type { NavCountsResponse, ThreadSummary } from '../../src/shared/contracts/api';
import {
  createIsolatedNotificationApp,
  createApprovedTestListing,
  verifyTestUser,
  type IsolatedHandle,
} from './dv05b-test-helpers';

const handles: IsolatedHandle[] = [];
afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

async function conversation(pushProvider?: PushDeliveryProvider) {
  const { app, bundle } = createIsolatedNotificationApp(handles, undefined, false, pushProvider);
  const admin = await verifyTestUser(app, '0599000001', 'الإدارة');
  bundle.sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.userId);
  const seller = await verifyTestUser(app, '0599000002', 'أسماء');
  const buyer = await verifyTestUser(app, '0599000003', 'سلمى');
  const { listingId } = await createApprovedTestListing(app, admin.cookie, seller.cookie, { titleAr: 'بنطلون جينز أزرق' });
  const post = (cookie: string, path: string, body: object = {}) => app.request(path, {
    method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const get = async <T>(cookie: string, path: string) => (await (await app.request(path, { headers: { Cookie: cookie } })).json()) as T;
  const send = async (cookie: string, bodyAr: string, threadId?: string) => {
    const res = await post(cookie, `/api/listings/${listingId}/messages`, { kind: 'text', bodyAr, threadId });
    expect(res.status).toBe(201);
    return ((await res.json()) as { threadId: string }).threadId;
  };
  const unread = async (cookie: string) => (await get<NavCountsResponse>(cookie, '/api/nav-counts')).unreadMessages;
  const firstThread = async (cookie: string) => (await get<{ items: ThreadSummary[] }>(cookie, '/api/threads')).items[0]!;
  return { seller, buyer, post, send, unread, firstThread };
}

it('clears the unread counters when the reader opens the conversation, for that reader only', async () => {
  const { seller, buyer, post, send, unread, firstThread } = await conversation();
  const threadId = await send(buyer.cookie, 'هل القطعة متوفرة؟');
  await send(buyer.cookie, 'وما الطول؟');
  await send(seller.cookie, 'نعم متوفرة', threadId);
  // The list may load before anything has asked for the counters, so it must not depend on them.
  expect((await firstThread(seller.cookie)).unreadCount).toBe(2);
  expect(await unread(seller.cookie)).toBe(2);
  expect((await firstThread(seller.cookie)).unreadCount).toBe(2);

  expect((await post(seller.cookie, `/api/threads/${threadId}/read`)).status).toBe(200);
  expect(await unread(seller.cookie)).toBe(0);
  expect((await firstThread(seller.cookie)).unreadCount).toBe(0);
  expect(await unread(buyer.cookie)).toBe(1);

  await send(buyer.cookie, 'شكراً');
  expect(await unread(seller.cookie)).toBe(1);
});

it('sends a push to the receiver as soon as the message is sent, while their app is closed', async () => {
  const push = vi.fn<PushDeliveryProvider['send']>(async () => ({ ok: true }));
  const { seller, buyer, post, send } = await conversation({ send: push });
  const ecdh = crypto.createECDH('prime256v1');
  const subscribed = await post(seller.cookie, '/api/notifications/push-subscriptions', {
    endpoint: 'https://fcm.googleapis.com/fcm/send/seller',
    keys: { p256dh: ecdh.generateKeys().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') },
  });
  expect(subscribed.status).toBe(201);
  push.mockClear();

  const threadId = await send(buyer.cookie, 'هل القطعة متوفرة؟');
  await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  expect(push.mock.calls[0]![1]).toMatchObject({ url: `/messages?threadId=${threadId}` });
});
