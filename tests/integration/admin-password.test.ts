import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import type { AdminsResponse } from '../../src/shared/contracts/admins';
import { StaffChallengePhoneAdapter } from '../../src/server/adapters/phone-verification';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { openDatabase } from '../../src/server/db/connection';
import { createApp } from '../../src/server/http/app';
import { ensureBootstrapAdmin, issueInvite } from '../../src/server/services/invitations';
import { ADMIN_PASSWORD, signInAdmin } from './admin-sign-in';

// Checking a password is slow on purpose, and some tests check several.
vi.setConfig({ testTimeout: 30_000 });

const OWNER = '+970599000001';
const LAYLA = '+970599777666';

function fixture() {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const now = new Date();
  const makeApp = () => createApp({
    ...db,
    now: () => new Date(now),
    otpProvider: new StaffChallengePhoneAdapter(),
    imageStorage: new LocalDiskImageStorage('data/uploads'),
    config: { inviteOnly: true, staffWhatsapp: '970599111222', adminPhone: OWNER, trustProxy: true },
  });
  const app = makeApp();
  ensureBootstrapAdmin(db.sqlite, OWNER, now.toISOString());

  const call = async (method: string, route: string, { cookie = '', body, invitation = '', ip = '203.0.113.7' }: {
    cookie?: string; body?: unknown; invitation?: string; ip?: string;
  } = {}, target = app) => target.request(route, {
    method,
    headers: { 'Content-Type': 'application/json', cookie, 'X-Invitation': invitation, 'X-Forwarded-For': ip },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const ask = (phone: string, invitation = '') => call('POST', '/api/auth/request-otp', { body: { phone }, invitation });
  const enter = (phone: string, password: string, ip?: string, target = app) =>
    call('POST', '/api/auth/password-sign-in', { body: { phone, password }, ip }, target);
  const role = async (cookie: string) =>
    (await (await call('GET', '/api/auth/me', { cookie })).json() as { user: { role: string; needsPassword?: boolean } | null }).user;

  /** Signs in through WhatsApp: ask with the number, have an admin or staff member confirm it, then open the session. */
  async function signInConfirmedBy(confirmer: string, phone: string, invitation = '') {
    const asked = await ask(phone, invitation);
    const { reference } = await asked.json() as { reference: string };
    const confirmed = await call('POST', '/api/admin/phone-confirmations', { cookie: confirmer, body: { reference, senderPhone: phone } });
    if (confirmed.status !== 200) return { status: confirmed.status, cookie: '' };
    const opened = await call('POST', '/api/auth/verify-otp', {
      cookie: asked.headers.get('set-cookie')!.split(';')[0], body: { phone, isAdultConfirmed: true }, invitation,
    });
    return { status: opened.status, cookie: sessionOf(opened) };
  }
  return {
    app, makeApp, sqlite: db.sqlite, now, call, ask, enter, role, signInConfirmedBy,
    signInOwner: () => signInAdmin(app, db.sqlite, OWNER),
    addLayla: (cookie: string) => call('POST', '/api/admin/admins', { cookie, body: { phone: LAYLA, name: 'ليلى' } }),
  };
}

const sessionOf = (response: Response) =>
  response.headers.getSetCookie().find((c) => c.startsWith('jenin_session='))!.split(';')[0]!;

it('lets the admin in with the number and their password, under either country code', async () => {
  const { ask, enter, role, signInOwner, sqlite } = fixture();
  await signInOwner();
  const asked = await ask('0599000001');
  expect(await asked.json()).toEqual({ phoneE164: OWNER, passwordRequired: true });
  // The number alone starts nothing that anybody could confirm.
  expect(asked.headers.get('set-cookie')).toBeNull();
  expect(sqlite.prepare('SELECT COUNT(*) FROM otp_challenges').pluck().get()).toBe(0);

  expect((await enter(OWNER, 'كلمة-سر-أخرى')).status).toBe(403);
  // An Arabic keyboard types Arabic digits for the same password.
  const entered = await enter('+972599000001', 'زيتون-جنين-٢٠٢٦');
  expect(entered.status).toBe(200);
  expect(await role(sessionOf(entered))).toMatchObject({ role: 'admin' });
});

it('gives no password entry to members, strangers, removed admins and admins without a password', async () => {
  const { app, sqlite, call, ask, enter, signInOwner, signInConfirmedBy, addLayla } = fixture();
  expect((await enter(OWNER, ADMIN_PASSWORD)).status).toBe(403);
  const owner = await signInOwner();
  expect((await signInConfirmedBy(owner, '+970599444333', issueInvite(sqlite).token)).status).toBe(200);
  expect((await enter('+970599444333', ADMIN_PASSWORD)).status).toBe(403);
  expect((await enter('+970599123123', ADMIN_PASSWORD)).status).toBe(403);

  await addLayla(owner);
  await signInAdmin(app, sqlite, LAYLA);
  const id = sqlite.prepare('SELECT id FROM users WHERE phone_e164 = ?').pluck().get(LAYLA) as string;
  expect((await call('DELETE', `/api/admin/admins/${id}`, { cookie: owner })).status).toBe(200);
  expect((await enter(LAYLA, ADMIN_PASSWORD)).status).toBe(403);
  expect(await (await ask(LAYLA)).json()).toHaveProperty('reference');
});

it('locks after five wrong tries for ten minutes, also after a restart, without locking other devices', async () => {
  const { makeApp, now, enter, signInOwner } = fixture();
  await signInOwner();
  for (let i = 0; i < 5; i += 1) expect((await enter(OWNER, 'wrong-password')).status).toBe(403);
  expect((await enter(OWNER, ADMIN_PASSWORD)).status).toBe(429);
  expect((await enter(OWNER, ADMIN_PASSWORD, '203.0.113.7', makeApp())).status).toBe(429);
  // Only the last address in the header comes from our own proxy; the visitor can invent the others.
  expect((await enter(OWNER, ADMIN_PASSWORD, '198.51.100.1, 203.0.113.7')).status).toBe(429);
  expect((await enter(OWNER, ADMIN_PASSWORD, '203.0.113.8')).status).toBe(200);
  now.setMinutes(now.getMinutes() + 11);
  expect((await enter(OWNER, ADMIN_PASSWORD)).status).toBe(200);
});

it('stops guesses that are spread over many addresses', async () => {
  const { enter, signInOwner } = fixture();
  await signInOwner();
  const statuses = await Promise.all(Array.from({ length: 31 }, (_, i) => enter(OWNER, 'wrong-password', `198.51.100.${i}`)));
  expect(statuses.filter((response) => response.status === 429).length).toBeGreaterThan(0);
});

it('asks a new admin to choose a password once an admin confirmed their number', async () => {
  const { call, enter, role, signInOwner, signInConfirmedBy, addLayla } = fixture();
  const owner = await signInOwner();
  expect((await role(owner))?.needsPassword).toBe(false);
  await addLayla(owner);
  const { cookie } = await signInConfirmedBy(owner, LAYLA);
  expect((await role(cookie))?.needsPassword).toBe(true);

  const choose = (password: string) => call('POST', '/api/auth/password', { cookie, body: { password } });
  expect((await choose('قصيرة')).status).toBe(400);
  // People who know the number would try it first.
  expect((await choose('0599777666')).status).toBe(400);
  expect((await choose('٠٥٩٩٧٧٧٦٦٦!')).status).toBe(400);
  expect((await choose('مطر-الصباح-9')).status).toBe(200);
  expect((await role(cookie))?.needsPassword).toBe(false);
  expect((await enter(LAYLA, 'مطر-الصباح-9')).status).toBe(200);
});

it('changes a password only with the current one, and signs out the other devices', async () => {
  const { call, enter, role, signInOwner } = fixture();
  const here = await signInOwner();
  const elsewhere = sessionOf(await enter(OWNER, ADMIN_PASSWORD));
  const change = (body: unknown) => call('POST', '/api/auth/password', { cookie: here, body });
  expect((await change({ password: 'كلمة-جديدة-77' })).status).toBe(403);
  expect((await change({ password: 'كلمة-جديدة-77', currentPassword: 'wrong-password' })).status).toBe(403);
  expect((await change({ password: 'كلمة-جديدة-77', currentPassword: ADMIN_PASSWORD })).status).toBe(200);
  expect(await role(here)).toMatchObject({ role: 'admin' });
  expect(await role(elsewhere)).toBeNull();
  expect((await enter(OWNER, ADMIN_PASSWORD)).status).toBe(403);
});

it('lets only admins have a password', async () => {
  const { sqlite, call, signInOwner, signInConfirmedBy } = fixture();
  const owner = await signInOwner();
  const { cookie } = await signInConfirmedBy(owner, LAYLA, issueInvite(sqlite).token);
  expect((await call('POST', '/api/auth/password', { cookie, body: { password: 'مطر-الصباح-9' } })).status).toBe(403);
  expect((await call('POST', '/api/auth/password', { body: { password: 'مطر-الصباح-9' } })).status).toBe(403);
});

it('lets another admin reset a forgotten password, which signs that admin out', async () => {
  const { call, ask, enter, role, signInOwner, signInConfirmedBy, addLayla } = fixture();
  const owner = await signInOwner();
  await addLayla(owner);
  const { cookie: layla } = await signInConfirmedBy(owner, LAYLA);
  await call('POST', '/api/auth/password', { cookie: layla, body: { password: 'مطر-الصباح-9' } });
  const list = async () => (await (await call('GET', '/api/admin/admins', { cookie: owner })).json() as AdminsResponse).items;
  const [ownerRow, laylaRow] = await list();
  expect(laylaRow).toMatchObject({ name: 'ليلى', hasPassword: true });
  expect(JSON.stringify(await list())).not.toContain('scrypt');

  const reset = (id: string, cookie: string) => call('DELETE', `/api/admin/admins/${id}/password`, { cookie });
  expect((await reset(ownerRow!.id, owner)).status).toBe(409);
  expect((await reset(laylaRow!.id, owner)).status).toBe(200);
  expect((await list())[1]).toMatchObject({ hasPassword: false });
  expect(await role(layla)).toBeNull();
  expect((await enter(LAYLA, 'مطر-الصباح-9')).status).toBe(403);
  expect(await (await ask(LAYLA)).json()).toHaveProperty('reference');
});

it('lets only an admin confirm the number of an admin', async () => {
  const { sqlite, call, ask, signInOwner, signInConfirmedBy, addLayla } = fixture();
  const owner = await signInOwner();
  const { cookie: staff } = await signInConfirmedBy(owner, '+970599444333', issueInvite(sqlite).token);
  sqlite.prepare("UPDATE users SET role = 'staff' WHERE phone_e164 = '+970599444333'").run();
  await addLayla(owner);

  expect((await signInConfirmedBy(staff, LAYLA)).status).toBe(403);
  // The other country code in front of the same number is still the admin's number.
  const { reference } = await (await ask(LAYLA)).json() as { reference: string };
  const swapped = { reference, senderPhone: '+972599777666' };
  expect((await call('POST', '/api/admin/phone-confirmations', { cookie: staff, body: swapped })).status).toBe(403);
  expect((await call('POST', '/api/admin/phone-confirmations', { cookie: owner, body: swapped })).status).toBe(200);
  expect((await signInConfirmedBy(staff, '+970599555444', issueInvite(sqlite).token)).status).toBe(200);
});

it('signs a member out when they become an admin, and drops requests that staff already confirmed', async () => {
  const { sqlite, call, ask, role, signInOwner, signInConfirmedBy, addLayla } = fixture();
  const owner = await signInOwner();
  const { cookie: oldSession } = await signInConfirmedBy(owner, LAYLA, issueInvite(sqlite).token);
  const asked = await ask(LAYLA);
  const { reference } = await asked.json() as { reference: string };
  await call('POST', '/api/admin/phone-confirmations', { cookie: owner, body: { reference, senderPhone: LAYLA } });

  expect((await addLayla(owner)).status).toBe(201);
  expect(await role(oldSession)).toBeNull();
  const late = await call('POST', '/api/auth/verify-otp', { cookie: asked.headers.get('set-cookie')!.split(';')[0], body: { phone: LAYLA } });
  expect(late.status).not.toBe(200);
});

it('does the same when the server settings name a member as the main admin', async () => {
  const { sqlite, now, role, signInOwner, signInConfirmedBy } = fixture();
  const owner = await signInOwner();
  const { cookie } = await signInConfirmedBy(owner, LAYLA, issueInvite(sqlite).token);
  ensureBootstrapAdmin(sqlite, LAYLA, now.toISOString());
  expect(await role(cookie)).toBeNull();
  // A restart with the same number signs nobody out.
  ensureBootstrapAdmin(sqlite, OWNER, now.toISOString());
  expect(await role(owner)).toMatchObject({ role: 'admin' });
});

it('refuses an older confirmed request once the password is set', async () => {
  const { app, sqlite, call, ask, signInOwner, addLayla } = fixture();
  const owner = await signInOwner();
  await addLayla(owner);
  const asked = await ask(LAYLA);
  const { reference } = await asked.json() as { reference: string };
  await call('POST', '/api/admin/phone-confirmations', { cookie: owner, body: { reference, senderPhone: LAYLA } });
  await signInAdmin(app, sqlite, LAYLA);
  const late = await call('POST', '/api/auth/verify-otp', { cookie: asked.headers.get('set-cookie')!.split(';')[0], body: { phone: LAYLA } });
  expect(late.status).not.toBe(200);
});

it('lets a removal or a reset win over a password check that is still running', async () => {
  const { app, sqlite, call, enter, signInOwner, addLayla } = fixture();
  const owner = await signInOwner();
  await addLayla(owner);
  const id = sqlite.prepare('SELECT id FROM users WHERE phone_e164 = ?').pluck().get(LAYLA) as string;
  sqlite.prepare('UPDATE users SET phone_verified = 1, is_adult_confirmed = 1 WHERE id = ?').run(id);
  const passwordHash = () => sqlite.prepare('SELECT admin_password_hash FROM users WHERE id = ?').pluck().get(id);
  const change = (cookie: string) => call('POST', '/api/auth/password', { cookie, body: { password: 'كلمة-جديدة-77', currentPassword: ADMIN_PASSWORD } });

  for (const route of [`/api/admin/admins/${id}/password`, `/api/admin/admins/${id}`]) {
    await addLayla(owner);
    const layla = await signInAdmin(app, sqlite, LAYLA);
    const entering = enter(LAYLA, ADMIN_PASSWORD);
    const changing = change(layla);
    // Both requests have read the old password and are busy checking it.
    await new Promise((resolve) => { setTimeout(resolve, 10); });
    expect((await call('DELETE', route, { cookie: owner })).status).toBe(200);
    expect((await entering).status).toBe(403);
    expect((await changing).status).toBe(409);
    expect(passwordHash()).toBeNull();
  }
});

it('sets the main admin password from the server, and refuses a weak one', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'jenin-password-'));
  onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));
  const run = (input: string) => spawnSync(process.execPath, ['--import', 'tsx', 'src/server/admin-password-cli.ts'], {
    encoding: 'utf8', input, timeout: 20_000, env: { ...process.env, DATA_DIR: dataDir, ADMIN_PHONE: '0599000001' },
  });
  expect(run('short\n').status).not.toBe(0);
  const done = run('زيتون-جنين-2026\n');
  expect(done.stderr).toBe('');
  expect(done.status).toBe(0);
  expect(done.stdout).not.toContain('زيتون');

  const db = openDatabase(path.join(dataDir, 'jenin.db'));
  const app = createApp({ ...db, otpProvider: new StaffChallengePhoneAdapter(), imageStorage: new LocalDiskImageStorage(dataDir), config: { inviteOnly: true, staffWhatsapp: '970599111222' } });
  const entered = await app.request('/api/auth/password-sign-in', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: OWNER, password: ADMIN_PASSWORD }),
  });
  db.sqlite.close();
  expect(entered.status).toBe(200);
}, 45_000);

it('flags unpassworded admins as adminApprovalRequired and disables whatsappAutoVerify', async () => {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  ensureBootstrapAdmin(db.sqlite, OWNER, new Date().toISOString());
  const app = createApp({
    ...db,
    otpProvider: new StaffChallengePhoneAdapter(),
    imageStorage: new LocalDiskImageStorage('data/uploads'),
    config: { inviteOnly: true, staffWhatsapp: '970599111222', adminPhone: OWNER, whatsappAppSecret: 'secret-1234567890' },
  });
  const res = await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: OWNER }),
  });
  expect(res.status).toBe(200);
  const json = await res.json() as { adminApprovalRequired?: boolean; whatsappAutoVerify?: boolean };
  expect(json.adminApprovalRequired).toBe(true);
  expect(json.whatsappAutoVerify).toBeUndefined();

  // Revoked unpassworded admin does not receive adminApprovalRequired
  db.sqlite.prepare("UPDATE pilot_invitations SET revoked_at = ? WHERE user_id IN (SELECT id FROM users WHERE role = 'admin')")
    .run(new Date().toISOString());
  const revokedRes = await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: OWNER }),
  });
  expect(revokedRes.status).toBe(200);
  expect((await revokedRes.json() as { adminApprovalRequired?: boolean }).adminApprovalRequired).toBeUndefined();
});
