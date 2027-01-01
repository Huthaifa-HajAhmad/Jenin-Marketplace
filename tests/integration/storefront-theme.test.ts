import { expect, it, onTestFinished } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { runMigrations } from '../../src/server/db/migrations';
import { users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureInvited } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';

const THEMES = ['olive', 'burgundy', 'indigo', 'mocha', 'obsidian'];

function setup(inviteOnly = false) {
  const bundle = openDatabase(':memory:');
  onTestFinished(() => { bundle.sqlite.close(); });
  const now = () => new Date('2026-12-30T18:00:00.000Z');
  const start = () => createApp({
    ...bundle,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    now,
    config: { inviteOnly },
  });
  let app = start();

  const signIn = (id: string, role: 'user' | 'staff' | 'admin', phoneE164: string, phoneVerified = true) => {
    bundle.db.insert(users).values({
      id, role, aliasName: id, phoneE164, phoneVerified, isAdultConfirmed: true, createdAt: now().toISOString(),
    }).run();
    return `jenin_session=${createSession(bundle.db, id, now()).rawToken}`;
  };
  const send = (method: string, url: string, body: unknown, cookie = '') => app.request(url, {
    method,
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
  const putTheme = (body: unknown, cookie?: string) => send('PUT', '/api/admin/settings/theme', body, cookie);
  const currentTheme = async (cookie = '') => {
    const res = await app.request('/api/auth/me', { headers: { cookie } });
    return (await res.json() as { theme?: string }).theme;
  };
  return { sqlite: bundle.sqlite, signIn, send, putTheme, currentTheme, restart: () => { app = start(); } };
}

it.each([false, true])('shows olive until an admin chooses a theme (invite-only: %s)', async (inviteOnly) => {
  const { signIn, currentTheme } = setup(inviteOnly);
  expect(await currentTheme()).toBe('olive');
  expect(await currentTheme(signIn('member', 'user', '+970599100001'))).toBe('olive');
});

it('shows the saved theme to guests and members, also after a restart', async () => {
  const { signIn, putTheme, currentTheme, restart } = setup();
  const admin = signIn('admin', 'admin', '+970599100001');
  const member = signIn('member', 'user', '+970599100002');
  for (const theme of THEMES) {
    const res = await putTheme({ theme }, admin);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ theme });
    expect(await currentTheme()).toBe(theme);
  }
  restart();
  expect(await currentTheme()).toBe('obsidian');
  expect(await currentTheme(member)).toBe('obsidian');
});

it('shows the saved theme to guests who have no invitation', async () => {
  const { signIn, putTheme, currentTheme, sqlite } = setup(true);
  const admin = signIn('admin', 'admin', '+970599100001');
  ensureInvited(sqlite, 'admin', '', '2026-12-30T18:00:00.000Z');
  expect((await putTheme({ theme: 'mocha' }, admin)).status).toBe(200);
  expect(await currentTheme()).toBe('mocha');
});

it('lets only verified admins change the theme', async () => {
  const { signIn, putTheme, currentTheme } = setup();
  expect((await putTheme({ theme: 'indigo' })).status).toBe(401);
  expect((await putTheme({ theme: 'indigo' }, signIn('member', 'user', '+970599100001'))).status).toBe(403);
  expect((await putTheme({ theme: 'indigo' }, signIn('staff', 'staff', '+970599100002'))).status).toBe(403);
  expect((await putTheme({ theme: 'indigo' }, signIn('unverified', 'admin', '+970599100003', false))).status).toBe(403);
  expect(await currentTheme()).toBe('olive');
});

it('rejects an unknown or missing theme and keeps the saved one', async () => {
  const { signIn, putTheme, currentTheme } = setup();
  const admin = signIn('admin', 'admin', '+970599100001');
  await putTheme({ theme: 'burgundy' }, admin);
  for (const body of [{ theme: 'pink' }, { theme: null }, {}, null]) {
    const res = await putTheme(body, admin);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'اختر لوناً من القائمة.' });
  }
  expect(await currentTheme()).toBe('burgundy');
});

it('keeps the theme and the other settings when either one changes', async () => {
  const { signIn, send, putTheme, currentTheme, sqlite } = setup();
  const admin = signIn('admin', 'admin', '+970599100001');
  const settings = () => sqlite.prepare('SELECT invite_only, parcel_delivery_fee_agorot, updated_by_id FROM app_settings').all();
  await send('PUT', '/api/admin/settings/delivery-fee', { parcelDeliveryFeeAgorot: 2500 }, admin);
  await send('PUT', '/api/admin/invitations/mode', { inviteOnly: false }, admin);
  await putTheme({ theme: 'indigo' }, admin);
  expect(settings()).toEqual([{ invite_only: 0, parcel_delivery_fee_agorot: 2500, updated_by_id: 'admin' }]);

  await send('PUT', '/api/admin/settings/delivery-fee', { parcelDeliveryFeeAgorot: 3000 }, admin);
  await send('PUT', '/api/admin/invitations/mode', { inviteOnly: false }, admin);
  expect(await currentTheme()).toBe('indigo');
});

it('sends the theme with the account at sign-in', async () => {
  const { signIn, send, putTheme } = setup();
  await putTheme({ theme: 'mocha' }, signIn('admin', 'admin', '+970599100001'));
  const phone = '0599222333';
  const { devCode } = await (await send('POST', '/api/auth/request-otp', { phone })).json() as { devCode: string };
  const res = await send('POST', '/api/auth/verify-otp', {
    phone, code: devCode, aliasName: 'سامي', area: 'جنين', isAdultConfirmed: true,
  });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ theme: 'mocha' });
});

it('adds the theme to a version 26 database without losing its settings', async () => {
  const { sqlite, currentTheme } = setup();
  sqlite.exec(`
    ALTER TABLE app_settings DROP COLUMN theme;
    DELETE FROM schema_migrations WHERE version >= 27;
    INSERT INTO app_settings (id, invite_only, parcel_delivery_fee_agorot) VALUES (1, 0, 2500);
  `);
  expect(runMigrations(sqlite)).toEqual([27]);
  expect(sqlite.prepare('SELECT invite_only, parcel_delivery_fee_agorot, theme FROM app_settings').get())
    .toEqual({ invite_only: 0, parcel_delivery_fee_agorot: 2500, theme: null });
  expect(await currentTheme()).toBe('olive');
});
