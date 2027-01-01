import { purgeExpiredAuth } from '../../src/server/services/auth-service';
import fs from 'node:fs';
import { expect, it, onTestFinished } from 'vitest';
import { createIsolatedNotificationApp, verifyTestUser, type IsolatedHandle } from './dv05b-test-helpers';

it('requires confirmation, protects open activity and removes access from every device', async () => {
  const handles: IsolatedHandle[] = [];
  const { app, bundle: { sqlite } } = createIsolatedNotificationApp(handles);
  onTestFinished(() => {
    sqlite.close();
    fs.rmSync(handles[0]!.tmpDir, { recursive: true, force: true });
  });
  const phone = '+970599777212';
  const login = () => verifyTestUser(app, phone, 'سارة');
  const { cookie, userId } = await login();
  const other = await login();
  const remove = (confirm = true) => app.request('/api/auth/account', {
    method: 'DELETE', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm }),
  });
  expect((await remove(false)).status).toBe(400);
  sqlite.prepare("UPDATE users SET merchant_application_status='pending' WHERE id=?").run(userId);
  expect((await remove()).status).toBe(409);
  sqlite.prepare("UPDATE users SET merchant_application_status='none' WHERE id=?").run(userId);
  expect((await remove()).status).toBe(200);
  expect((await remove()).status).toBe(401);
  const me = await app.request('/api/auth/me', { headers: { cookie: other.cookie } });
  expect(await me.json()).toEqual({ user: null, theme: 'olive' });
  expect(sqlite.prepare('SELECT 1 FROM otp_challenges WHERE phone_e164=?').get(phone)).toBeUndefined();
  expect(sqlite.prepare('SELECT phone_e164,alias_name FROM users WHERE id=?').get(userId))
    .toEqual({ phone_e164: 'deleted-' + userId, alias_name: 'حساب محذوف' });
  expect((await login()).userId).not.toBe(userId);
});

it('purges expired credentials without another phone request and preserves live sessions', async () => {
  const handles: IsolatedHandle[] = [];
  const { app, bundle: { sqlite } } = createIsolatedNotificationApp(handles);
  onTestFinished(() => {
    sqlite.close();
    fs.rmSync(handles[0]!.tmpDir, { recursive: true, force: true });
  });
  await verifyTestUser(app, '+970599777213', 'سارة');
  purgeExpiredAuth(sqlite, new Date('2026-12-10T10:11:00Z'));
  expect(sqlite.prepare('SELECT COUNT(*) FROM otp_challenges').pluck().get()).toBe(0);
  expect(sqlite.prepare('SELECT COUNT(*) FROM sessions').pluck().get()).toBe(1);
  purgeExpiredAuth(sqlite, new Date('2027-01-10T10:00:00Z'));
  expect(sqlite.prepare('SELECT COUNT(*) FROM sessions').pluck().get()).toBe(0);
});
