import { expect, it, onTestFinished } from 'vitest';
import type { NavCountsResponse, PendingPhoneRequestsResponse } from '../../src/shared/contracts/api';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { openDatabase } from '../../src/server/db/connection';
import { createApp } from '../../src/server/http/app';
import { ensureBootstrapAdmin, issueInvite } from '../../src/server/services/invitations';
import { signInAdmin } from './admin-sign-in';

const ADMIN_PHONE = '+970599000001';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function fixture() {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const now = new Date();
  const app = createApp({
    ...db,
    now: () => new Date(now),
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('data/uploads'),
    config: {
      inviteOnly: true, staffWhatsapp: '970599111222', adminPhone: ADMIN_PHONE,
    },
  });
  ensureBootstrapAdmin(db.sqlite, ADMIN_PHONE, now.toISOString());

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(path, { method: 'POST', headers: { ...JSON_HEADERS, ...headers }, body: JSON.stringify(body) });

  /** Asks to sign in, as the phone page does. Without an invitation the visitor is a stranger or a member. */
  async function ask(phone: string, invitation?: string) {
    const response = await post('/api/auth/request-otp', { phone }, invitation ? { 'X-Invitation': invitation } : {});
    expect(response.status).toBe(200);
    const { reference } = await response.json() as { reference: string };
    return { reference, proof: response.headers.get('set-cookie')!.split(';')[0]! };
  }

  async function verify(phone: string, proof: string, invitation?: string) {
    const response = await post('/api/auth/verify-otp', { phone, isAdultConfirmed: true }, {
      cookie: proof, ...(invitation ? { 'X-Invitation': invitation } : {}),
    });
    expect(response.status).toBe(200);
    return response.headers.getSetCookie().find((c) => c.startsWith('jenin_session='))!.split(';')[0]!;
  }

  const staff = { cookie: await signInAdmin(app, db.sqlite, ADMIN_PHONE) };

  const get = async <T>(path: string) => await (await app.request(path, { headers: staff })).json() as T;
  return {
    app, sqlite: db.sqlite, now, ask, verify, staff,
    confirm: (reference: string, senderPhone: string) =>
      post('/api/admin/phone-confirmations', { reference, senderPhone }, staff),
    pending: async () => (await get<PendingPhoneRequestsResponse>('/api/admin/phone-requests')).items,
    counted: async () => (await get<NavCountsResponse>('/api/nav-counts')).admin?.pendingPhoneRequests,
  };
}

it('lists who is waiting, so staff can confirm without copying the reference', async () => {
  const { sqlite, ask, verify, confirm, pending, counted } = await fixture();
  const invite = issueInvite(sqlite, 'سارة من المخيم');
  const request = await ask('0599777666', invite.token);

  const [waiting, ...others] = await pending();
  expect(others).toEqual([]);
  expect(waiting).toMatchObject({ reference: request.reference, phoneE164: '+970599777666', name: 'سارة من المخيم', isMember: false });
  expect(await counted()).toBe(1);

  expect((await confirm(waiting!.reference, waiting!.phoneE164)).status).toBe(200);
  expect(await pending()).toEqual([]);
  expect(await counted()).toBe(0);
  await verify('0599777666', request.proof, invite.token);
});

it('lists only requests that can still be confirmed, and the counter agrees', async () => {
  const { sqlite, now, ask, pending, counted } = await fixture();
  const { token } = issueInvite(sqlite);
  await ask('0599777666', token);
  // The same number again, written with the other country code: only the newest request counts.
  const newest = await ask('+972599777666', token);
  // Two people who opened the same link are both waiting.
  const friend = await ask('0599777555', token);

  expect((await pending()).map((item) => item.reference).sort()).toEqual([newest.reference, friend.reference].sort());
  expect(await counted()).toBe(2);

  now.setMinutes(now.getMinutes() + 31);
  expect(await pending()).toEqual([]);
  expect(await counted()).toBe(0);
});

it('names returning members and keeps their requests apart', async () => {
  const { sqlite, ask, verify, confirm, pending } = await fixture();
  const { token } = issueInvite(sqlite);
  const joined = await ask('0599777666', token);
  await confirm(joined.reference, '0599777666');
  await verify('0599777666', joined.proof, token);
  sqlite.prepare("UPDATE users SET alias_name = 'سارة' WHERE phone_e164 = '+970599777666'").run();
  const first = await ask('0599777666');
  const second = await ask('0599777666');

  const items = await pending();
  expect(items.map((item) => item.reference).sort()).toEqual([first.reference, second.reference].sort());
  expect(items[0]).toMatchObject({ name: 'سارة', isMember: true });
});

it('never lists a visitor who has no invitation, and hides the list from everyone but staff', async () => {
  const { app, sqlite, ask, verify, confirm, pending } = await fixture();
  await ask('0599123123');
  expect(await pending()).toEqual([]);

  expect((await app.request('/api/admin/phone-requests')).status).toBe(403);
  const { token } = issueInvite(sqlite);
  const member = await ask('0599777666', token);
  await confirm(member.reference, '0599777666');
  const cookie = await verify('0599777666', member.proof, token);
  expect((await app.request('/api/admin/phone-requests', { headers: { cookie } })).status).toBe(403);
});

it('lets staff answer up to 30 minutes later, and the waiting browser can still finish', async () => {
  const { app, sqlite, now, ask, verify, confirm, pending } = await fixture();
  const { token } = issueInvite(sqlite);
  const request = await ask('0599777666', token);
  now.setMinutes(now.getMinutes() + 29);
  expect((await pending()).map((item) => item.reference)).toEqual([request.reference]);
  expect((await confirm(request.reference, '0599777666')).status).toBe(200);
  await verify('0599777666', request.proof, token);

  // The browser drops its half of the proof by itself, so that must live as long as the request.
  const response = await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { ...JSON_HEADERS, 'X-Invitation': issueInvite(sqlite).token }, body: JSON.stringify({ phone: '0599777555' }),
  });
  expect(response.headers.get('set-cookie')).toContain('Max-Age=1800');
});

it('refuses members and strangers at the same moment, so a limit never tells who is a member', async () => {
  const { app, sqlite, ask, verify, confirm } = await fixture();
  const { token } = issueInvite(sqlite);
  const joined = await ask('0599777666', token);
  await confirm(joined.reference, '0599777666');
  await verify('0599777666', joined.proof, token);
  const statuses = async (phone: string) => {
    const seen = [];
    for (let i = 0; i < 6; i++) {
      seen.push((await app.request('/api/auth/request-otp', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ phone }) })).status);
    }
    return seen;
  };
  const stranger = await statuses('0599123123');
  expect(stranger).toEqual([200, 200, 200, 200, 200, 429]);
  expect(await statuses('0599777666')).toEqual(stranger);
});

it('lets only an admin confirm a request for the number of an admin', async () => {
  const { app, sqlite, ask, verify, confirm } = await fixture();
  const { token } = issueInvite(sqlite);
  const helper = await ask('0599777666', token);
  await confirm(helper.reference, '0599777666');
  const cookie = await verify('0599777666', helper.proof, token);
  sqlite.prepare("UPDATE users SET role = 'staff' WHERE phone_e164 = '+970599777666'").run();

  // A new admin has no password yet, so they still sign in through WhatsApp.
  const secondInvite = issueInvite(sqlite).token;
  const newAdmin = await ask('0599777555', secondInvite);
  await confirm(newAdmin.reference, '0599777555');
  await verify('0599777555', newAdmin.proof, secondInvite);
  sqlite.prepare("UPDATE users SET role = 'admin' WHERE phone_e164 = '+970599777555'").run();

  const { reference } = await ask('0599777555');
  const asStaff = await app.request('/api/admin/phone-confirmations', {
    method: 'POST', headers: { ...JSON_HEADERS, cookie }, body: JSON.stringify({ reference, senderPhone: '+972599777555' }),
  });
  expect(asStaff.status).toBe(403);
  expect((await confirm(reference, '0599777555')).status).toBe(200);
});
