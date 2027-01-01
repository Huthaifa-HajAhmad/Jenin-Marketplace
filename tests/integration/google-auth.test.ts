import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { expect, it, onTestFinished, vi } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import {
  DevPhoneVerificationAdapter,
  StaffChallengePhoneAdapter,
  maskPhoneE164,
} from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { MIGRATIONS } from '../../src/server/db/migrations';
import { serverSettings } from '../../src/server/settings';
import { listingPhotos, listings, users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureInvited, addAdmin } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';
import { setAdminPassword } from '../../src/server/services/admin-password';
import { selectDonationRecipient } from '../../src/server/services/donation-service';
import { issueInvite } from '../../src/server/services/invitations';
import { listPendingPhoneRequests } from '../../src/server/services/staff-confirmation';

const verify = vi.hoisted(() => vi.fn());
vi.mock('google-auth-library', () => ({ OAuth2Client: class { verifyIdToken = verify; } }));

function fixture(enabled = true, devOtp = false, inviteOnly = true) {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const app = createApp({
    ...db,
    otpProvider: devOtp ? new DevPhoneVerificationAdapter() : new StaffChallengePhoneAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    config: { inviteOnly, trustProxy: true, googleClientId: enabled ? 'pilot.apps.googleusercontent.com' : undefined },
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
  const send = (cookie = '', extraHeaders: Record<string, string> = {}) => app.request('/api/auth/google' + (cookie ? '/link' : ''), {
    method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie, ...extraHeaders },
    body: JSON.stringify({ credential: 'signed-token' }),
  });
  return { app, send, account, sqlite: db.sqlite, db: db.db };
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

it('links a pending Google account when an admin signs in with a password and confirms it', async () => {
  const { app, account, send, sqlite } = fixture(true, true);
  account('adm', 'admin', '+970599000009');
  await setAdminPassword(sqlite, 'adm', 'زيتون-جنين-2026');
  const pendingRes = await send();
  const pendingCookie = cookiePair(pendingRes, 'jenin_google_link');
  const pendingJson = await pendingRes.json() as { confirmationId: string };

  const entered = await app.request('/api/auth/password-sign-in', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: pendingCookie },
    body: JSON.stringify({
      phone: '+970599000009',
      password: 'زيتون-جنين-2026',
      linkPendingGoogleConfirmation: pendingJson.confirmationId,
    }),
  });
  expect(entered.status).toBe(200);
  expect(await entered.json()).toMatchObject({ user: { id: 'adm', googleLinked: true }, googleLinkOutcome: 'linked' });
  expect(entered.headers.getSetCookie().some((c) => c.startsWith('jenin_google_link=;'))).toBe(true);
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts').pluck().get()).toBe(1);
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
  expect(await onIp.json()).toEqual({ user: null, theme: 'olive', inviteOnly: true });
  const spoofed = await app.request('/api/auth/me', { headers: { 'x-forwarded-host': 'evil.example, 34.139.53.39' } });
  expect(await spoofed.json()).toEqual({ user: null, theme: 'olive', inviteOnly: true });
  const userinfo = await app.request('/api/auth/me', { headers: { host: '34.139.53.39@example.com' } });
  expect(await userinfo.json()).toEqual({ user: null, theme: 'olive', inviteOnly: true });
  const ipPort = await app.request('/api/auth/me', { headers: { host: '34.139.53.39:443' } });
  expect(await ipPort.json()).toEqual({ user: null, theme: 'olive', inviteOnly: true });
  const ipv6 = await app.request('/api/auth/me', { headers: { host: '[::1]:3001' } });
  expect(await ipv6.json()).toEqual({ user: null, theme: 'olive', inviteOnly: true });
  const forwardedDomain = await app.request('/api/auth/me', { headers: { 'x-forwarded-host': '34.139.53.39, souqjenin.dpdns.org' } });
  expect(await forwardedDomain.json()).toEqual({ user: null, theme: 'olive', googleClientId: 'pilot.apps.googleusercontent.com', inviteOnly: true });
  const onDomain = await app.request('/api/auth/me', { headers: { host: 'souqjenin.dpdns.org' } });
  expect(await onDomain.json()).toEqual({ user: null, theme: 'olive', googleClientId: 'pilot.apps.googleusercontent.com', inviteOnly: true });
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

it('links staff Google accounts, preserves verified links on promotion, cleans up on logout/delete, and rejects literal أخرى', async () => {
  const { app, account, send, sqlite } = fixture(true, true);
  account('stf', 'user', '+970599222111');
  sqlite.prepare("UPDATE users SET role = 'staff' WHERE id = 'stf'").run();
  const stfPendingRes = await send();
  const pending = cookiePair(stfPendingRes, 'jenin_google_link');
  const stfPendingBody = await stfPendingRes.json() as { confirmationId: string };
  const stfOtp = await (await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '+970599222111' }),
  })).json() as { devCode: string };
  const stfRes = await app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: pending },
    body: JSON.stringify({
      phone: '+970599222111',
      code: stfOtp.devCode,
      linkPendingGoogle: true,
      linkPendingGoogleConfirmation: stfPendingBody.confirmationId,
    }),
  });
  expect(await stfRes.json()).toMatchObject({ user: { id: 'stf', googleLinked: true }, googleLinkOutcome: 'linked' });

  // Promoting a phone-verified Google-linked user preserves their Google link
  const memberCookie = account('m1', 'user', '+970599222333');
  sqlite.prepare('DELETE FROM google_accounts WHERE user_id = ?').run('stf');
  expect((await send(memberCookie)).status).toBe(200);
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts WHERE user_id = ?').pluck().get('m1')).toBe(1);
  addAdmin(sqlite, { phone: '+970599222333', name: 'm1' }, new Date().toISOString());
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts WHERE user_id = ?').pluck().get('m1')).toBe(1);
  sqlite.prepare('DELETE FROM google_accounts WHERE user_id = ?').run('m1');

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

it('rejects unverified admin/user links and invalid credentials', async () => {
  const { account, send, sqlite } = fixture();
  const admCookie = account('1', 'admin');
  sqlite.exec("UPDATE users SET phone_verified=0 WHERE id='1'");
  expect((await send(admCookie)).status).toBe(403);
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

it('starts a direct Google signup when an invite token is valid without consuming it yet', async () => {
  const { app, send, sqlite } = fixture();
  const { id: inviteId, token } = issueInvite(sqlite);
  verify.mockResolvedValueOnce({
    getPayload: () => ({ sub: 'new-google-sub', email: 'sara@example.com', email_verified: true, name: 'سارة' }),
  });

  const pendingRes = await send('', { 'x-invitation': token });
  expect(pendingRes.status).toBe(200);
  const pendingCookie = cookiePair(pendingRes, 'jenin_google_link');
  expect(pendingRes.headers.getSetCookie().find((c) => c.startsWith('jenin_google_link=')) ?? '').toContain('HttpOnly');
  expect(await pendingRes.json()).toMatchObject({
    pendingLink: true,
    pendingMode: 'signup',
    googleLabel: 'sara@example.com',
    suggestedName: 'سارة',
  });
  expect(sqlite.prepare('SELECT used_at FROM pilot_invitations WHERE id = ?').pluck().get(inviteId)).toBeNull();
  expect(sqlite.prepare('SELECT COUNT(*) FROM users').pluck().get()).toBe(0);

  const meRes = await app.request('/api/auth/me', { headers: { host: 'souqjenin.dpdns.org', cookie: pendingCookie } });
  expect(await meRes.json()).toMatchObject({
    user: null,
    pendingGoogle: { label: 'sara@example.com', suggestedName: 'سارة', mode: 'signup' },
  });
});

it('completes a direct Google signup atomically with phone and no WhatsApp step, then signs in in 1 tap', async () => {
  const { app, send, sqlite } = fixture();
  const { id: inviteId, token } = issueInvite(sqlite);
  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'signup-sub', email: 'sara@example.com', email_verified: true, name: 'سارة' }),
  });

  const pendingCookie = cookiePair(await send('', { 'x-invitation': token }), 'jenin_google_link');
  const completeRes = await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, cookie: pendingCookie },
    body: JSON.stringify({ aliasName: 'سارة', area: 'جنين', phone: '0597778899', isAdultConfirmed: true }),
  });
  expect(completeRes.status).toBe(200);
  expect(completeRes.headers.getSetCookie().some((c) => c.startsWith('jenin_google_link=;'))).toBe(true);
  expect(completeRes.headers.getSetCookie().some((c) => c.startsWith('jenin_session='))).toBe(true);
  expect(await completeRes.json()).toMatchObject({
    user: {
      aliasName: 'سارة',
      area: 'جنين',
      role: 'user',
      phoneVerified: false,
      googleLinked: true,
      accountVerified: true,
      isAdultConfirmed: true,
    },
  });
  expect(sqlite.prepare('SELECT used_at FROM pilot_invitations WHERE id = ?').pluck().get(inviteId)).not.toBeNull();

  const secondLogin = await send();
  expect(secondLogin.status).toBe(200);
  expect(secondLogin.headers.get('set-cookie')).toContain('jenin_session=');
  expect(await secondLogin.json()).toMatchObject({ user: { aliasName: 'سارة', googleLinked: true, phoneVerified: false, accountVerified: true } });
});

it('grants full market access to Google-only members and allows deleting their own account', async () => {
  const { app, send, sqlite } = fixture();
  const { token } = issueInvite(sqlite);
  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'market-sub', email: 'buyer@example.com', email_verified: true, name: 'ندى' }),
  });
  const pendingCookie = cookiePair(await send('', { 'x-invitation': token }), 'jenin_google_link');
  const completeRes = await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, cookie: pendingCookie },
    body: JSON.stringify({ aliasName: 'ندى', area: 'جنين', phone: '0598887766', isAdultConfirmed: true }),
  });
  const sessionCookie = cookiePair(completeRes, 'jenin_session');

  expect((await app.request('/api/nav-counts', { headers: { cookie: sessionCookie } })).status).toBe(200);
  expect((await app.request('/api/listings?listingType=donation', { headers: { cookie: sessionCookie } })).status).toBe(200);
  expect((await app.request('/api/auth/profile', {
    method: 'PATCH',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: sessionCookie },
    body: JSON.stringify({ aliasName: 'ندى الجديدة', area: 'قباطية' }),
  })).status).toBe(200);
  const createListingRes = await app.request('/api/seller/listings', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: sessionCookie },
    body: JSON.stringify({}),
  });
  expect(createListingRes.status).toBe(400);
  expect((await app.request('/api/auth/account', {
    method: 'DELETE',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: sessionCookie },
    body: JSON.stringify({ confirm: true }),
  })).status).toBe(200);
});

it('blocks unlinking Google while phone is unverified and allows it after phone verification', async () => {
  const { app, send, sqlite } = fixture(true, true);
  const { token } = issueInvite(sqlite);
  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'unlink-sub', email: 'u@example.com', email_verified: true, name: 'عمر' }),
  });
  const pendingCookie = cookiePair(await send('', { 'x-invitation': token }), 'jenin_google_link');
  const completeRes = await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, cookie: pendingCookie },
    body: JSON.stringify({ aliasName: 'عمر', area: 'جنين', phone: '0591114455', isAdultConfirmed: true }),
  });
  const sessionCookie = cookiePair(completeRes, 'jenin_session');

  const blocked = await app.request('/api/auth/google/link', {
    method: 'DELETE',
    headers: { origin: 'http://localhost', cookie: sessionCookie },
  });
  expect(blocked.status).toBe(409);

  // Unauthenticated OTP request without an invite cannot claim an unverified Google-only phone
  const unauthOtp = await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '+970591114455' }),
  });
  expect(unauthOtp.status).toBe(403);

  // Authenticated in-session OTP verification verifies the phone and unlocks unlink
  const otpRes = await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: sessionCookie },
    body: JSON.stringify({ phone: '+970591114455' }),
  });
  expect(otpRes.status).toBe(200);
  const { devCode } = await otpRes.json() as { devCode: string };
  const verified = await app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: sessionCookie },
    body: JSON.stringify({ phone: '+970591114455', code: devCode }),
  });
  expect(verified.status).toBe(200);
  expect(await verified.json()).toMatchObject({ user: { phoneVerified: true, googleLinked: true, accountVerified: true } });

  const allowed = await app.request('/api/auth/google/link', {
    method: 'DELETE',
    headers: { origin: 'http://localhost', cookie: sessionCookie },
  });
  expect(allowed.status).toBe(200);
  expect(await allowed.json()).toEqual({ linked: false });
});

it('prevents pre-account hijacking when a WhatsApp user verifies a phone claimed unverified by a Google signup', async () => {
  const { app, send, sqlite } = fixture(true, true);
  const { token: attackerInvite } = issueInvite(sqlite);
  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'attacker-sub', email: 'atk@example.com', email_verified: true, name: 'مهاجم' }),
  });
  const pendingCookie = cookiePair(await send('', { 'x-invitation': attackerInvite }), 'jenin_google_link');
  const atkComplete = await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': attackerInvite, cookie: pendingCookie },
    body: JSON.stringify({ aliasName: 'مهاجم', area: 'جنين', phone: '0597001111', isAdultConfirmed: true }),
  });
  expect(atkComplete.status).toBe(200);
  const atkId = ((await atkComplete.json()) as { user: { id: string } }).user.id;

  // Staff list must not treat the unverified Google contact phone as an existing verified member
  sqlite.prepare(
    "INSERT INTO otp_challenges (id, phone_e164, code_hash, invitation_id, staff_confirmed, attempts, expires_at, created_at) VALUES ('otp_chk', '+970597001111', 'hash', NULL, 0, 0, '2099-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')",
  ).run();
  const pendingReq = listPendingPhoneRequests(sqlite, new Date('2026-01-01T00:00:00.000Z')).find((r) => r.reference === 'otp_chk');
  expect(pendingReq?.isMember).toBe(false);

  // Victim verifies the same phone using their own invite in a separate browser
  const { id: victimInviteId, token: victimInvite } = issueInvite(sqlite);
  const otpRes = await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-invitation': victimInvite },
    body: JSON.stringify({ phone: '+970597001111' }),
  });
  expect(otpRes.status).toBe(200);
  const { devCode } = await otpRes.json() as { devCode: string };
  const verified = await app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-invitation': victimInvite },
    body: JSON.stringify({ phone: '+970597001111', code: devCode }),
  });
  expect(verified.status).toBe(200);
  const victimUser = ((await verified.json()) as { user: { id: string; phoneVerified: boolean; googleLinked: boolean; isAdultConfirmed: boolean } }).user;
  expect(victimUser.id).not.toBe(atkId);
  expect(victimUser.phoneVerified).toBe(true);
  expect(victimUser.googleLinked).toBe(false);
  expect(victimUser.isAdultConfirmed).toBe(false);
  expect(sqlite.prepare('SELECT used_at, user_id FROM pilot_invitations WHERE id = ?').get(victimInviteId))
    .toMatchObject({ user_id: victimUser.id });
  expect(sqlite.prepare('SELECT phone_e164 FROM users WHERE id = ?').pluck().get(atkId)).toBe(`unverified-${atkId}`);
  expect(maskPhoneE164(`unverified-${atkId}`)).toBe('غير مؤكد');
  expect(maskPhoneE164(`deleted-${atkId}`)).toBe('حساب محذوف');

  // Attacker's Google login stays isolated to attacker's own account
  const atkAgain = await send();
  expect(atkAgain.status).toBe(200);
  expect(((await atkAgain.json()) as { user: { id: string } }).user.id).toBe(atkId);
});

it('refuses to merge a Google signup onto an already-registered phone and allows typo retry without downgrading', async () => {
  const { app, account, send, sqlite } = fixture(true, true);
  account('existing', 'user', '+970599444555');
  account('adm', 'admin', '+970599000009');
  await setAdminPassword(sqlite, 'adm', 'زيتون-جنين-2026');
  const { id: inviteId, token } = issueInvite(sqlite);
  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'collision-sub', email: 'c@example.com', email_verified: true, name: 'رامي' }),
  });
  const pendingCookie = cookiePair(await send('', { 'x-invitation': token }), 'jenin_google_link');

  const collision = await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, cookie: pendingCookie },
    body: JSON.stringify({ aliasName: 'رامي', area: 'جنين', phone: '+972599444555', isAdultConfirmed: true }),
  });
  expect(collision.status).toBe(409);
  const collisionBody = await collision.json() as { code: string; error: string };
  expect(collisionBody.code).toBe('PHONE_ALREADY_REGISTERED');
  expect(collisionBody.error).not.toContain('لربط Google');
  expect(sqlite.prepare('SELECT used_at FROM pilot_invitations WHERE id = ?').pluck().get(inviteId)).toBeNull();
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts').pluck().get()).toBe(0);

  // Pending signup cookie stays in 'signup' mode so correcting a typo works
  const meRes = await app.request('/api/auth/me', { headers: { host: 'souqjenin.dpdns.org', cookie: pendingCookie } });
  expect(await meRes.json()).toMatchObject({ pendingGoogle: { mode: 'signup' } });

  const adminCollision = await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, cookie: pendingCookie },
    body: JSON.stringify({ aliasName: 'رامي', area: 'جنين', phone: '+970599000009', isAdultConfirmed: true }),
  });
  expect(adminCollision.status).toBe(409);
  expect(((await adminCollision.json()) as { error: string }).error).not.toContain('واتساب');

  const retryOk = await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, cookie: pendingCookie },
    body: JSON.stringify({ aliasName: 'رامي', area: 'جنين', phone: '+970599444999', isAdultConfirmed: true }),
  });
  expect(retryOk.status).toBe(200);
  expect(await retryOk.json()).toMatchObject({ user: { aliasName: 'رامي', googleLinked: true, phoneVerified: false } });
});

it('rate-limits Google signup completion per Google subject across different IPs and fresh cookies', async () => {
  const { app, account, send, sqlite } = fixture(true, true);
  account('target', 'user', '+970599888111');
  const { token } = issueInvite(sqlite);
  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'probe-sub', email: 'p@example.com', email_verified: true, name: 'فاحص' }),
  });

  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) {
    const ip = `198.51.100.${i + 1}`;
    const c = cookiePair(await send('', { 'x-invitation': token, 'x-forwarded-for': ip }), 'jenin_google_link');
    const r = await app.request('/api/auth/google/complete', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, 'x-forwarded-for': ip, cookie: c },
      body: JSON.stringify({ aliasName: 'فاحص', area: 'جنين', phone: '+970599888111', isAdultConfirmed: true }),
    });
    statuses.push(r.status);
  }
  expect(statuses.slice(0, 5)).toEqual([409, 409, 409, 409, 409]);
  expect(statuses[5]).toBe(429);
});

it('handles expired, invalid, missing, and open-mode invitations on Google signup', async () => {
  const { app, send, sqlite } = fixture();
  const { id: expId, token: expToken } = issueInvite(sqlite);
  sqlite.prepare('UPDATE pilot_invitations SET expires_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', expId);
  expect((await send('', { 'x-invitation': expToken })).status).toBe(410);

  // Stale/invalid invite token falls back to link mode instead of locking returning members in a 403 loop
  const invalidInvite = await send('', { 'x-invitation': 'not-a-valid-token' });
  expect(invalidInvite.status).toBe(200);
  expect(await invalidInvite.json()).toMatchObject({ pendingLink: true, pendingMode: 'link' });
  const linkCookie = cookiePair(invalidInvite, 'jenin_google_link');
  const completeWithLink = await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: linkCookie },
    body: JSON.stringify({ aliasName: 'سارة', area: 'جنين', phone: '0592223399', isAdultConfirmed: true }),
  });
  expect(completeWithLink.status).toBe(401);

  const missingInvite = await send();
  expect(missingInvite.status).toBe(200);
  expect(await missingInvite.json()).toMatchObject({ pendingLink: true, pendingMode: 'link' });

  const open = fixture(true, false, false);
  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'open-sub', email: 'open@example.com', email_verified: true, name: 'منى' }),
  });
  const openPending = await open.send();
  expect(openPending.status).toBe(200);
  expect(await openPending.json()).toMatchObject({ pendingLink: true, pendingMode: 'signup', suggestedName: 'منى' });
  const openCookie = cookiePair(openPending, 'jenin_google_link');
  const openComplete = await open.app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: openCookie },
    body: JSON.stringify({ aliasName: 'منى', area: 'جنين', phone: '0592223344', isAdultConfirmed: true }),
  });
  expect(openComplete.status).toBe(200);
  expect(await openComplete.json()).toMatchObject({ user: { aliasName: 'منى', googleLinked: true, phoneVerified: false, accountVerified: true } });
});

it('revokes Google access when promoting a Google-only member to admin', async () => {
  const { app, send, sqlite } = fixture();
  const { token } = issueInvite(sqlite);
  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'promo-sub', email: 'promo@example.com', email_verified: true, name: 'ليلى' }),
  });
  const pendingCookie = cookiePair(await send('', { 'x-invitation': token }), 'jenin_google_link');
  const completeRes = await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, cookie: pendingCookie },
    body: JSON.stringify({ aliasName: 'ليلى', area: 'جنين', phone: '0595551122', isAdultConfirmed: true }),
  });
  const { user: { id } } = await completeRes.json() as { user: { id: string } };
  expect(sqlite.prepare('SELECT COUNT(*) FROM sessions WHERE user_id = ?').pluck().get(id)).toBe(1);

  addAdmin(sqlite, { phone: '+970595551122', name: 'ليلى' }, new Date().toISOString());
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts WHERE user_id = ?').pluck().get(id)).toBe(0);
  expect(sqlite.prepare('SELECT COUNT(*) FROM sessions WHERE user_id = ?').pluck().get(id)).toBe(0);
  expect((await send()).status).toBe(200); // unknown subject again, not signed in as admin
});

it('lets Google-only members create listings, rejects non-user role in donations, and upgrades v21 pending links', async () => {
  const { app, send, sqlite, db } = fixture();
  const { token } = issueInvite(sqlite);
  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'seller-sub', email: 'seller@example.com', email_verified: true, name: 'أحمد' }),
  });
  const pendingCookie = cookiePair(await send('', { 'x-invitation': token }), 'jenin_google_link');
  const completeRes = await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, cookie: pendingCookie },
    body: JSON.stringify({ aliasName: 'أحمد', area: 'جنين', phone: '0594441100', isAdultConfirmed: true }),
  });
  const sessionCookie = cookiePair(completeRes, 'jenin_session');
  const { user: { id: sellerId } } = await completeRes.json() as { user: { id: string } };
  const nowIso = new Date().toISOString();

  db.insert(listingPhotos).values({
    id: 'ph_g1', uploaderId: sellerId, listingId: null, displayKey: 'd1.webp', thumbKey: 't1.webp', width: 800, height: 800, sortOrder: 0, createdAt: nowIso,
  }).run();
  const created = await app.request('/api/seller/listings', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: sessionCookie },
    body: JSON.stringify({
      sellerChannel: 'personal',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'dresses',
      titleAr: 'فستان قطني أنيق',
      descriptionAr: 'بحالة ممتازة وملبوس مرة واحدة فقط',
      colorAr: 'أخضر',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'like_new',
      noKnownDefects: true,
      measurements: { chestWidthCm: 48, waistCm: 38, lengthCm: 110 },
      priceAgorot: 8000,
      fulfillmentOptions: ['shop_pickup'],
      area: 'جنين',
      photoIds: ['ph_g1'],
    }),
  });
  expect(created.status).toBe(201);

  // Donation role guard: staff row manually given a google_accounts entry with phone_verified=0 is rejected
  db.insert(users).values({
    id: 'stf_g', role: 'staff', aliasName: 'موظف', phoneE164: '+970599123000', phoneVerified: false, isAdultConfirmed: true, createdAt: nowIso,
  }).run();
  sqlite.prepare("INSERT INTO google_accounts(subject, user_id) VALUES ('stf-sub', 'stf_g')").run();
  db.insert(listings).values({
    id: 'don_1', sellerId, sellerChannel: 'personal', listingType: 'donation', serviceMode: 'self', category: 'dresses',
    titleAr: 'فستان للتبرع', descriptionAr: 'نظيف ومرتب', colorAr: 'أبيض', sizeLabel: 'M', sizeType: 'letter', condition: 'good',
    priceAgorot: 0, feeRateBps: 0, expectedFeeAgorot: 0, expectedProceedsAgorot: 0, area: 'جنين',
    moderationStatus: 'active', normalizedText: 'فستان للتبرع', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: nowIso, updatedAt: nowIso,
  }).run();
  sqlite.prepare(
    "INSERT INTO donation_requests (id, listing_id, requester_id, donor_id, delivery_area, note_ar, status, created_at, updated_at) VALUES ('dr_1', 'don_1', 'stf_g', ?, 'جنين', 'طلب', 'pending', ?, ?)",
  ).run(sellerId, nowIso, nowIso);
  const denied = selectDonationRecipient({ sqlite }, sellerId, 'dr_1');
  expect(denied.ok).toBe(false);

  // Migration 22 preserves pre-existing v21 pending_google_links rows with mode='link' and suggested_name=NULL
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-mig22-'));
  onTestFinished(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const dbFile = path.join(tmpDir, 'v21.db');
  const legacy = new Database(dbFile);
  legacy.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  for (const m of MIGRATIONS.filter((x) => x.version <= 21)) {
    m.apply(legacy);
    legacy.prepare('INSERT INTO schema_migrations VALUES (?, ?, CURRENT_TIMESTAMP)').run(m.version, m.name);
  }
  legacy.prepare(
    "INSERT INTO pending_google_links (token_hash, subject, label, expires_at, created_at) VALUES ('h1', 'sub1', 'old@example.com', '2099-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')",
  ).run();
  legacy.close();
  const upgraded = openDatabase(dbFile);
  onTestFinished(() => { upgraded.sqlite.close(); });
  const row = upgraded.sqlite.prepare('SELECT label, suggested_name, mode FROM pending_google_links WHERE token_hash = ?').get('h1');
  expect(row).toEqual({ label: 'old@example.com', suggested_name: null, mode: 'link' });
});

it('validates Google signup completion and sanitizes suggestedName', async () => {
  const { app, account, send, sqlite } = fixture();
  const { token } = issueInvite(sqlite);
  // Missing pending cookie
  expect((await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token },
    body: JSON.stringify({ aliasName: 'سارة', area: 'جنين', phone: '0593334455', isAdultConfirmed: true }),
  })).status).toBe(401);

  // Dirty Google display name containing phone number is not pre-filled
  verify.mockResolvedValueOnce({
    getPayload: () => ({ sub: 'dirty-sub', email: 'dirty@example.com', email_verified: true, name: 'Call 0591234567' }),
  });
  const dirtyRes = await send('', { 'x-invitation': token });
  const dirtyJson = await dirtyRes.json() as { suggestedName: string | null };
  expect(dirtyJson.suggestedName).toBeNull();
  const dirtyCookie = cookiePair(dirtyRes, 'jenin_google_link');

  // Validation failures return 400 without consuming cookie
  for (const body of [
    { aliasName: 'سارة', area: 'أخرى', phone: '0593334455', isAdultConfirmed: true },
    { aliasName: 'سارة', area: 'جنين', phone: '123', isAdultConfirmed: true },
    { aliasName: 'سارة 0591234567', area: 'جنين', phone: '0593334455', isAdultConfirmed: true },
  ]) {
    expect((await app.request('/api/auth/google/complete', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, cookie: dirtyCookie },
      body: JSON.stringify(body),
    })).status).toBe(400);
  }

  // Already-linked subject returns 409
  const c1 = account('u1', 'user', '+970599666777');
  verify.mockResolvedValueOnce({
    getPayload: () => ({ sub: 'dirty-sub', email: 'dirty@example.com', email_verified: true }),
  });
  expect((await send(c1)).status).toBe(200);
  const linkedConflict = await app.request('/api/auth/google/complete', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, cookie: dirtyCookie },
    body: JSON.stringify({ aliasName: 'سارة', area: 'جنين', phone: '0593334455', isAdultConfirmed: true }),
  });
  expect(linkedConflict.status).toBe(409);
  expect(await linkedConflict.json()).toMatchObject({ code: 'GOOGLE_ALREADY_LINKED' });
});

it('lets a signed-in Google-only user verify a corrected phone via STAFF_WHATSAPP and blocks claiming another member phone', async () => {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const app = createApp({
    ...db,
    otpProvider: new StaffChallengePhoneAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    config: { inviteOnly: true, trustProxy: true, staffWhatsapp: '970599111222', googleClientId: 'pilot.apps.googleusercontent.com' },
  });
  const now = new Date().toISOString();
  db.db.insert(users).values({
    id: 'usr_other', role: 'user', aliasName: 'خالد', phoneE164: '+970599333222', phoneVerified: true, isAdultConfirmed: true, createdAt: now,
  }).run();
  ensureInvited(db.sqlite, 'usr_other', '', now);

  const { token } = issueInvite(db.sqlite);
  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'fix-phone-sub', email: 'fix@example.com', email_verified: true, name: 'ندى' }),
  });
  const pCookie = cookiePair(await app.request('/api/auth/google', {
    method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token },
    body: JSON.stringify({ credential: 'tok' }),
  }), 'jenin_google_link');
  const complete = await app.request('/api/auth/google/complete', {
    method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-invitation': token, cookie: pCookie },
    body: JSON.stringify({ aliasName: 'ندى', area: 'جنين', phone: '0591002003', isAdultConfirmed: true }),
  });
  expect(complete.status).toBe(200);
  const sCookie = cookiePair(complete, 'jenin_session');
  const googleUserId = ((await complete.json()) as { user: { id: string } }).user.id;

  // Trying to claim another verified member's phone while signed in fails honestly with 409
  const takenReq = await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: sCookie },
    body: JSON.stringify({ phone: '+970599333222' }),
  });
  expect(takenReq.status).toBe(409);

  // Correcting a mistyped phone via STAFF_WHATSAPP saves a real challenge row for staff
  const reqRes = await app.request('/api/auth/request-otp', {
    method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: sCookie },
    body: JSON.stringify({ phone: '0591002004' }),
  });
  expect(reqRes.status).toBe(200);
  const proofCookie = cookiePair(reqRes, 'jenin_proof');
  const { reference } = await reqRes.json() as { reference: string };
  expect(listPendingPhoneRequests(db.sqlite, new Date()).some((r) => r.reference === reference)).toBe(true);

  // Staff confirms the corrected phone
  db.sqlite.prepare('UPDATE otp_challenges SET staff_confirmed = 1 WHERE id = ?').run(reference);
  const verRes = await app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: `${sCookie}; ${proofCookie}` },
    body: JSON.stringify({ phone: '0591002004' }),
  });
  expect(verRes.status).toBe(200);
  expect(await verRes.json()).toMatchObject({
    user: { id: googleUserId, phoneVerified: true, googleLinked: true, phoneMasked: '+9705***004' },
  });
  // Now unlinking Google succeeds on the same user ID
  expect((await app.request('/api/auth/google/link', {
    method: 'DELETE', headers: { origin: 'http://localhost', cookie: sCookie },
  })).status).toBe(200);
});

it('reports inviteStatus on /api/auth/me and upgrades pending Google link mode when a valid invite arrives later', async () => {
  const { app, send, sqlite } = fixture();
  // Tap Google before opening invite -> mode starts as 'link'
  const pendingCookie = cookiePair(await send(), 'jenin_google_link');
  const invalidMe = await app.request('/api/auth/me', {
    headers: { host: 'souqjenin.dpdns.org', cookie: pendingCookie, 'x-invitation': 'bad-token' },
  });
  expect(await invalidMe.json()).toMatchObject({ inviteOnly: true, inviteStatus: 'invalid', pendingGoogle: { mode: 'link' } });

  const { id: expId, token: expToken } = issueInvite(sqlite);
  sqlite.prepare('UPDATE pilot_invitations SET expires_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', expId);
  const expiredMe = await app.request('/api/auth/me', {
    headers: { host: 'souqjenin.dpdns.org', cookie: pendingCookie, 'x-invitation': expToken },
  });
  expect(await expiredMe.json()).toMatchObject({ inviteOnly: true, inviteStatus: 'expired', pendingGoogle: { mode: 'link' } });

  // Now open a valid invite link in the same browser -> upgrades pendingGoogle.mode from 'link' to 'signup'
  const { token: validToken } = issueInvite(sqlite);
  const validMe = await app.request('/api/auth/me', {
    headers: { host: 'souqjenin.dpdns.org', cookie: pendingCookie, 'x-invitation': validToken },
  });
  expect(await validMe.json()).toMatchObject({ inviteOnly: true, inviteStatus: 'valid', pendingGoogle: { mode: 'signup' } });
});
