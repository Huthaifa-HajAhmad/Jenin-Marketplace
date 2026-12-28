import { expect, it, onTestFinished, vi } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter, StaffChallengePhoneAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { serverSettings } from '../../src/server/settings';
import { users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureInvited, addAdmin } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';
import { setAdminPassword } from '../../src/server/services/admin-password';
import { issueInvite } from '../../src/server/services/invitations';

const verify = vi.hoisted(() => vi.fn());
vi.mock('google-auth-library', () => ({ OAuth2Client: class { verifyIdToken = verify; } }));

function fixture(enabled = true, devOtp = false) {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const app = createApp({
    ...db,
    otpProvider: devOtp ? new DevPhoneVerificationAdapter() : new StaffChallengePhoneAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    config: { inviteOnly: true, trustProxy: true, googleClientId: enabled ? 'pilot.apps.googleusercontent.com' : undefined },
  });
  const account = (id: string, role: 'user' | 'admin' = 'user', phone = '+97059900000' + id) => {
    const createdAt = new Date().toISOString();
    db.db.insert(users).values({ id, role, aliasName: id, phoneE164: phone, phoneVerified: true, isAdultConfirmed: true, createdAt }).run();
    ensureInvited(db.sqlite, id, '', createdAt);
    return 'jenin_session=' + createSession(db.db, id, new Date()).rawToken;
  };
  verify.mockReset().mockResolvedValue({
    getPayload: () => ({ sub: 'stable-id', email: 'member@example.com', email_verified: true }),
  });
  const send = (cookie = '') => app.request('/api/auth/google' + (cookie ? '/link' : ''), {
    method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie },
    body: JSON.stringify({ credential: 'signed-token' }),
  });
  return { app, send, account, sqlite: db.sqlite };
}

function cookiePair(res: Response, name: string): string {
  return res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(';')[0] ?? '';
}

it('requires a verified member before linking, then signs in without a second phone request', async () => {
  const { account, send, sqlite } = fixture();
  const pendingRes = await send();
  expect(pendingRes.status).toBe(200);
  const pendingCookie = pendingRes.headers.getSetCookie().find((c) => c.startsWith('jenin_google_link=')) ?? '';
  expect(pendingCookie).toContain('HttpOnly');
  expect(pendingCookie).not.toMatch(/Max-Age=/i);
  expect(await pendingRes.json()).toMatchObject({ pendingLink: true, googleLabel: 'member@example.com' });
  expect((await send(account('1'))).status).toBe(200);
  expect(verify).toHaveBeenCalledWith({ idToken: 'signed-token', audience: 'pilot.apps.googleusercontent.com' });
  const response = await send();
  expect(response.headers.get('set-cookie')).toContain('jenin_session=');
  expect(await response.json()).toMatchObject({ user: { id: '1', googleLinked: true } });
  expect((await send(account('2'))).status).toBe(409);
  sqlite.exec("UPDATE pilot_invitations SET revoked_at='today' WHERE user_id='1'");
  expect((await send()).status).toBe(403);
});

it('auto-links a pending Google account on phone verification for a returning member', async () => {
  const { app, account, send } = fixture(true, true);
  account('1', 'user', '+970599111222');
  const pendingRes = await send();
  expect(pendingRes.status).toBe(200);
  const pendingCookie = cookiePair(pendingRes, 'jenin_google_link');
  expect(pendingCookie).not.toBe('');

  const meWithPending = await app.request('/api/auth/me', { headers: { host: 'souqjenin.dpdns.org', cookie: pendingCookie } });
  expect(await meWithPending.json()).toMatchObject({
    user: null,
    googleClientId: 'pilot.apps.googleusercontent.com',
    pendingGoogle: { label: 'member@example.com' },
  });

  const otpRes = await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '+970599111222' }),
  });
  const { devCode } = await otpRes.json() as { devCode: string };
  const verified = await app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: pendingCookie },
    body: JSON.stringify({ phone: '+970599111222', code: devCode, linkPendingGoogle: true }),
  });
  expect(verified.status).toBe(200);
  expect(await verified.json()).toMatchObject({ user: { id: '1', googleLinked: true }, googleLinkOutcome: 'linked' });
  expect(verified.headers.getSetCookie().some((c) => c.startsWith('jenin_google_link=;'))).toBe(true);

  const direct = await send();
  expect(direct.status).toBe(200);
  expect(await direct.json()).toMatchObject({ user: { id: '1', googleLinked: true } });
});

it('defers pending Google linking for a new invited member until profile completion', async () => {
  const { app, send, sqlite } = fixture(true, true);
  const { token } = issueInvite(sqlite);
  const pendingCookie = cookiePair(await send(), 'jenin_google_link');

  const otpRes = await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-invitation': token },
    body: JSON.stringify({ phone: '+970599333444' }),
  });
  const { devCode } = await otpRes.json() as { devCode: string };
  const verified = await app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-invitation': token, cookie: pendingCookie },
    body: JSON.stringify({ phone: '+970599333444', code: devCode, linkPendingGoogle: true }),
  });
  expect(verified.status).toBe(200);
  const verifiedJson = await verified.json() as { user: { googleLinked: boolean; isAdultConfirmed: boolean }; googleLinkOutcome?: string };
  expect(verifiedJson.user.isAdultConfirmed).toBe(false);
  expect(verifiedJson.user.googleLinked).toBe(false);
  expect(verifiedJson.googleLinkOutcome).toBeUndefined();
  const sessionCookie = cookiePair(verified, 'jenin_session');

  const profileRes = await app.request('/api/auth/profile', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: `${sessionCookie}; ${pendingCookie}` },
    body: JSON.stringify({ aliasName: 'سارة', area: 'جنين', isAdultConfirmed: true, linkPendingGoogle: true }),
  });
  expect(profileRes.status).toBe(200);
  expect(await profileRes.json()).toMatchObject({ user: { googleLinked: true, isAdultConfirmed: true }, googleLinkOutcome: 'linked' });
});

it('clears a pending Google link without linking when an admin signs in with a password', async () => {
  const { app, account, send, sqlite } = fixture(true, true);
  account('adm', 'admin', '+970599000009');
  await setAdminPassword(sqlite, 'adm', 'زيتون-جنين-2026');
  const pendingCookie = cookiePair(await send(), 'jenin_google_link');

  const entered = await app.request('/api/auth/password-sign-in', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: pendingCookie },
    body: JSON.stringify({ phone: '+970599000009', password: 'زيتون-جنين-2026' }),
  });
  expect(entered.status).toBe(200);
  expect(await entered.json()).toMatchObject({ user: { id: 'adm', googleLinked: false }, googleLinkOutcome: 'admin_not_allowed' });
  expect(entered.headers.getSetCookie().some((c) => c.startsWith('jenin_google_link=;'))).toBe(true);
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts').pluck().get()).toBe(0);
});

it('cancels a pending Google link on DELETE /api/auth/google/pending', async () => {
  const { app, send, sqlite } = fixture();
  const pendingCookie = cookiePair(await send(), 'jenin_google_link');
  expect(sqlite.prepare('SELECT COUNT(*) FROM pending_google_links').pluck().get()).toBe(1);
  const cancelled = await app.request('/api/auth/google/pending', {
    method: 'DELETE', headers: { origin: 'http://localhost', cookie: pendingCookie },
  });
  expect(cancelled.status).toBe(200);
  expect(sqlite.prepare('SELECT COUNT(*) FROM pending_google_links').pluck().get()).toBe(0);
});

it('omits googleClientId on bare IP hosts and includes it on domains', async () => {
  const { app } = fixture();
  const onIp = await app.request('/api/auth/me', { headers: { host: '34.139.53.39' } });
  expect(await onIp.json()).toEqual({ user: null, inviteOnly: true });
  const spoofed = await app.request('/api/auth/me', { headers: { 'x-forwarded-host': 'evil.example, 34.139.53.39' } });
  expect(await spoofed.json()).toEqual({ user: null, inviteOnly: true });
  const userinfo = await app.request('/api/auth/me', { headers: { host: '34.139.53.39@example.com' } });
  expect(await userinfo.json()).toEqual({ user: null, inviteOnly: true });
  const ipPort = await app.request('/api/auth/me', { headers: { host: '34.139.53.39:443' } });
  expect(await ipPort.json()).toEqual({ user: null, inviteOnly: true });
  const ipv6 = await app.request('/api/auth/me', { headers: { host: '[::1]:3001' } });
  expect(await ipv6.json()).toEqual({ user: null, inviteOnly: true });
  const forwardedDomain = await app.request('/api/auth/me', { headers: { 'x-forwarded-host': '34.139.53.39, souqjenin.dpdns.org' } });
  expect(await forwardedDomain.json()).toEqual({ user: null, googleClientId: 'pilot.apps.googleusercontent.com', inviteOnly: true });
  const onDomain = await app.request('/api/auth/me', { headers: { host: 'souqjenin.dpdns.org' } });
  expect(await onDomain.json()).toEqual({ user: null, googleClientId: 'pilot.apps.googleusercontent.com', inviteOnly: true });
});

it('does not link a pending Google cookie without explicit linkPendingGoogle confirmation', async () => {
  const { app, account, send, sqlite } = fixture(true, true);
  account('1', 'user', '+970599555666');
  const pendingCookie = cookiePair(await send(), 'jenin_google_link');
  const { devCode } = await (await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '+970599555666' }),
  })).json() as { devCode: string };
  const verified = await app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: pendingCookie },
    body: JSON.stringify({ phone: '+970599555666', code: devCode }),
  });
  expect(verified.status).toBe(200);
  expect(await verified.json()).toMatchObject({ user: { id: '1', googleLinked: false } });
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts').pluck().get()).toBe(0);
  expect(sqlite.prepare('SELECT COUNT(*) FROM pending_google_links').pluck().get()).toBe(0);
});

it('reports conflicts, rejects expired/replayed links, and unlinks on demand', async () => {
  const { app, account, send, sqlite } = fixture(true, true);
  const c1 = account('1', 'user', '+970599111001');
  account('2', 'user', '+970599111002');
  // Start pending link while 'stable-id' is still unlinked, then link user 1 first to simulate the race/conflict
  const pendingForConflict = cookiePair(await send(), 'jenin_google_link');
  expect(pendingForConflict).not.toBe('');
  expect((await send(c1)).status).toBe(200);

  // Conflict: subject already linked to user 1, try auto-linking user 2
  const otp2 = await (await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '+970599111002' }),
  })).json() as { devCode: string };
  const conflictRes = await app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: pendingForConflict },
    body: JSON.stringify({ phone: '+970599111002', code: otp2.devCode, linkPendingGoogle: true }),
  });
  expect(await conflictRes.json()).toMatchObject({ user: { id: '2', googleLinked: false }, googleLinkOutcome: 'conflict' });

  // Replay of consumed cookie does nothing
  const otp1 = await (await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '+970599111001' }),
  })).json() as { devCode: string };
  const replay = await app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: pendingForConflict },
    body: JSON.stringify({ phone: '+970599111001', code: otp1.devCode, linkPendingGoogle: true }),
  });
  expect((await replay.json() as { googleLinkOutcome?: string }).googleLinkOutcome).toBeUndefined();

  // Conflict: user 1 already linked to 'stable-id', try auto-linking 'other-sub'
  verify.mockResolvedValueOnce({ getPayload: () => ({ sub: 'other-sub', email: 'other@example.com', email_verified: true }) });
  const pendingOther = cookiePair(await send(), 'jenin_google_link');
  const otp1b = await (await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '+970599111001' }),
  })).json() as { devCode: string };
  const conflict2 = await app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: pendingOther },
    body: JSON.stringify({ phone: '+970599111001', code: otp1b.devCode, linkPendingGoogle: true }),
  });
  expect(await conflict2.json()).toMatchObject({ user: { id: '1', googleLinked: true }, googleLinkOutcome: 'conflict' });

  // Expired pending link is ignored and cleared by /me
  verify.mockResolvedValueOnce({ getPayload: () => ({ sub: 'exp-sub', email: 'exp@example.com', email_verified: true }) });
  const expCookie = cookiePair(await send(), 'jenin_google_link');
  sqlite.prepare('UPDATE pending_google_links SET expires_at = ?').run('2020-01-01T00:00:00.000Z');
  const meExp = await app.request('/api/auth/me', { headers: { host: 'souqjenin.dpdns.org', cookie: expCookie } });
  expect((await meExp.json() as { pendingGoogle?: unknown }).pendingGoogle).toBeUndefined();
  expect(meExp.headers.getSetCookie().some((c) => c.startsWith('jenin_google_link=;'))).toBe(true);

  // Unlink works
  const unlinked = await app.request('/api/auth/google/link', {
    method: 'DELETE', headers: { origin: 'http://localhost', cookie: c1 },
  });
  expect(unlinked.status).toBe(200);
  expect(await unlinked.json()).toEqual({ linked: false });
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts WHERE user_id = ?').pluck().get('1')).toBe(0);
});

it('rejects linking for staff/unpassworded admins, clears link on promotion, cleans up on logout/delete, and rejects literal أخرى', async () => {
  const { app, account, send, sqlite } = fixture(true, true);
  account('stf', 'user', '+970599222111');
  sqlite.prepare("UPDATE users SET role = 'staff' WHERE id = 'stf'").run();
  const pending = cookiePair(await send(), 'jenin_google_link');
  const stfOtp = await (await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '+970599222111' }),
  })).json() as { devCode: string };
  const stfRes = await app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: pending },
    body: JSON.stringify({ phone: '+970599222111', code: stfOtp.devCode, linkPendingGoogle: true }),
  });
  expect(await stfRes.json()).toMatchObject({ user: { id: 'stf', googleLinked: false }, googleLinkOutcome: 'admin_not_allowed' });

  // Promoting a Google-linked user deletes their Google link
  const memberCookie = account('m1', 'user', '+970599222333');
  expect((await send(memberCookie)).status).toBe(200);
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts WHERE user_id = ?').pluck().get('m1')).toBe(1);
  addAdmin(sqlite, { phone: '+970599222333', name: 'm1' }, new Date().toISOString());
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts WHERE user_id = ?').pluck().get('m1')).toBe(0);

  // Logout deletes pending_google_links row
  const logoutPending = cookiePair(await send(), 'jenin_google_link');
  expect(sqlite.prepare('SELECT COUNT(*) FROM pending_google_links').pluck().get()).toBe(1);
  await app.request('/api/auth/logout', { method: 'POST', headers: { origin: 'http://localhost', cookie: logoutPending } });
  expect(sqlite.prepare('SELECT COUNT(*) FROM pending_google_links').pluck().get()).toBe(0);

  // Delete account deletes pending_google_links row
  const uCookie = account('del1', 'user', '+970599222444');
  const delPending = cookiePair(await send(), 'jenin_google_link');
  await app.request('/api/auth/account', {
    method: 'DELETE',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: `${uCookie}; ${delPending}` },
    body: JSON.stringify({ confirm: true }),
  });
  expect(sqlite.prepare('SELECT COUNT(*) FROM pending_google_links').pluck().get()).toBe(0);

  // Literal 'أخرى' rejected on both POST and PATCH /api/auth/profile
  const newCookie = account('p1', 'user', '+970599222555');
  sqlite.prepare("UPDATE users SET is_adult_confirmed = 0 WHERE id = 'p1'").run();
  expect((await app.request('/api/auth/profile', {
    method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: newCookie },
    body: JSON.stringify({ aliasName: 'سارة', area: 'أخرى', isAdultConfirmed: true }),
  })).status).toBe(400);
  sqlite.prepare("UPDATE users SET is_adult_confirmed = 1 WHERE id = 'p1'").run();
  expect((await app.request('/api/auth/profile', {
    method: 'PATCH', headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: newCookie },
    body: JSON.stringify({ aliasName: 'سارة', area: 'أخرى' }),
  })).status).toBe(400);
});

it('rejects admin links, unverified accounts and invalid credentials', async () => {
  const { account, send, sqlite } = fixture();
  expect((await send(account('1', 'admin'))).status).toBe(403);
  const cookie = account('2');
  sqlite.exec("UPDATE users SET phone_verified=0 WHERE id='2'");
  expect((await send(cookie)).status).toBe(403);
  expect(verify).not.toHaveBeenCalled();
  verify.mockRejectedValueOnce(new Error('invalid'));
  expect((await send()).status).toBe(401);
});

it('does not accept a Google credential when disabled', async () => {
  expect((await fixture(false).send()).status).toBe(404);
  expect(verify).not.toHaveBeenCalled();
});

it('requires a domain before enabling Google in production', () => {
  expect(() => serverSettings({
    NODE_ENV: 'production', TRUSTED_ORIGINS: 'https://192.0.2.1', GOOGLE_CLIENT_ID: 'pilot.apps.googleusercontent.com',
  })).toThrow(/Google sign-in requires a domain/);
});
