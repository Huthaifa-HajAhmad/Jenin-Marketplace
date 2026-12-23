import crypto from 'node:crypto';
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createIsolatedNotificationApp,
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

const ecdh = crypto.createECDH('prime256v1');
const keys = {
  p256dh: ecdh.generateKeys().toString('base64url'),
  auth: crypto.randomBytes(16).toString('base64url'),
};

async function twoSubscribedMembers() {
  const { app, bundle } = createIsolatedNotificationApp(handles);
  const member = async (phone: string, alias: string, endpoint: string) => {
    const { cookie } = await verifyTestUser(app, phone, alias);
    const res = await app.request('/api/notifications/push-subscriptions', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint, keys }),
    });
    expect(res.status).toBe(201);
    return { cookie, endpoint };
  };
  const first = await member('0599000001', 'سلمى', 'https://fcm.googleapis.com/fcm/send/first');
  const second = await member('0599000002', 'هادي', 'https://fcm.googleapis.com/fcm/send/second');
  const logout = (body?: string) => app.request('/api/auth/logout', {
    method: 'POST',
    headers: { Cookie: first.cookie, 'Content-Type': 'application/json' },
    body,
  });
  const endpoints = () => bundle.sqlite
    .prepare('SELECT endpoint FROM push_subscriptions ORDER BY endpoint').pluck().all();
  const isSignedIn = async () => {
    const res = await app.request('/api/auth/me', { headers: { Cookie: first.cookie } });
    return ((await res.json()) as { user: unknown }).user !== null;
  };
  return { first, second, logout, endpoints, isSignedIn, bundle };
}

describe('sign-out and device notifications', () => {
  it("removes this device's subscription together with the session", async () => {
    const { first, second, logout, endpoints, isSignedIn } = await twoSubscribedMembers();
    expect((await logout(JSON.stringify({ pushEndpoint: first.endpoint }))).status).toBe(200);
    expect(endpoints()).toEqual([second.endpoint]);
    expect(await isSignedIn()).toBe(false);
  });

  it("cannot remove another member's subscription", async () => {
    const { first, second, logout, endpoints } = await twoSubscribedMembers();
    expect((await logout(JSON.stringify({ pushEndpoint: second.endpoint }))).status).toBe(200);
    expect(endpoints()).toEqual([first.endpoint, second.endpoint]);
  });

  it.each([undefined, 'not json', JSON.stringify({ pushEndpoint: 7 })])(
    'still signs out when the request body is %s',
    async (body) => {
      const { logout, endpoints, isSignedIn } = await twoSubscribedMembers();
      expect((await logout(body)).status).toBe(200);
      expect(endpoints()).toHaveLength(2);
      expect(await isSignedIn()).toBe(false);
    },
  );

  it('keeps the subscription when ending the session fails', async () => {
    const { first, logout, endpoints, isSignedIn, bundle } = await twoSubscribedMembers();
    bundle.sqlite.exec(
      "CREATE TRIGGER refuse BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'refused'); END",
    );
    expect((await logout(JSON.stringify({ pushEndpoint: first.endpoint }))).status).toBe(500);
    expect(endpoints()).toHaveLength(2);
    expect(await isSignedIn()).toBe(true);
  });
});
