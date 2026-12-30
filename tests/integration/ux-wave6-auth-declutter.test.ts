import { expect, it, onTestFinished, vi } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { setAdminPassword } from '../../src/server/services/admin-password';
import { addAdmin, ensureInvited } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';
import { ensureBootstrapAdmin } from '../../src/server/services/invitations';

const verify = vi.hoisted(() => vi.fn());
vi.mock('google-auth-library', () => ({ OAuth2Client: class { verifyIdToken = verify; } }));

function setup(staffWhatsapp = '970599111222') {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const app = createApp({
    ...db,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    config: { inviteOnly: true, trustProxy: true, staffWhatsapp, googleClientId: 'pilot.apps.googleusercontent.com' },
  });
  const mkUser = (id: string, role: 'user' | 'staff' | 'admin', phone: string, phoneVerified = true) => {
    const createdAt = new Date().toISOString();
    db.db.insert(users).values({
      id, role, aliasName: id, phoneE164: phone, phoneVerified, isAdultConfirmed: true, createdAt,
    }).run();
    ensureInvited(db.sqlite, id, '', createdAt);
    return `jenin_session=${createSession(db.db, id, new Date()).rawToken}`;
  };
  verify.mockReset().mockImplementation(async ({ idToken }: { idToken: string }) => ({
    getPayload: () => ({ sub: `sub-${idToken}`, email: `${idToken}@example.com`, email_verified: true }),
  }));
  const google = (token: string, cookie = '') => app.request('/api/auth/google' + (cookie ? '/link' : ''), {
    method: 'POST',
    headers: { origin: 'http://localhost', host: 'souqjenin.dpdns.org', 'content-type': 'application/json', cookie },
    body: JSON.stringify({ credential: token }),
  });
  return { app, db, sqlite: db.sqlite, mkUser, google };
}

function cookiePair(res: Response, name: string): string {
  return res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(';')[0] ?? '';
}

it('allows verified admins and staff to link and sign in with Google, waives needsPassword, and prevents unlink lockout', async () => {
  const { app, db, sqlite, mkUser, google } = setup();
  const admCookie = mkUser('adm', 'admin', '+970599100001');
  const stfCookie = mkUser('stf', 'staff', '+970599100002');

  // Unlinked admin without password still needs password (or Google)
  const meBefore = await (await app.request('/api/auth/me', { headers: { host: 'souqjenin.dpdns.org', cookie: admCookie } })).json() as {
    user: { googleLinked: boolean; needsPassword: boolean; hasPassword: boolean };
  };
  expect(meBefore.user).toMatchObject({ googleLinked: false, needsPassword: true, hasPassword: false });

  // Verified admin & staff can link Google directly
  expect((await google('adm-tok', admCookie)).status).toBe(200);
  expect((await google('stf-tok', stfCookie)).status).toBe(200);

  // Admin with Google linked no longer has needsPassword=true
  const meAfter = await (await app.request('/api/auth/me', { headers: { host: 'souqjenin.dpdns.org', cookie: admCookie } })).json() as {
    user: { googleLinked: boolean; needsPassword: boolean; hasPassword: boolean };
  };
  expect(meAfter.user).toMatchObject({ googleLinked: true, needsPassword: false, hasPassword: false });

  // Admin can sign in directly with Google (1 tap)
  const admSignIn = await google('adm-tok');
  expect(admSignIn.status).toBe(200);
  expect(await admSignIn.json()).toMatchObject({ user: { id: 'adm', role: 'admin', googleLinked: true, needsPassword: false } });

  // Staff can sign in directly with Google
  const stfSignIn = await google('stf-tok');
  expect(stfSignIn.status).toBe(200);
  expect(await stfSignIn.json()).toMatchObject({ user: { id: 'stf', role: 'staff', googleLinked: true } });

  // Cannot unlink Google while admin has no password (would lock admin out)
  const blockedUnlink = await app.request('/api/auth/google/link', {
    method: 'DELETE',
    headers: { origin: 'http://localhost', cookie: admCookie },
  });
  expect(blockedUnlink.status).toBe(409);

  // Once password is set, admin signs back in and can unlink Google safely
  await setAdminPassword(sqlite, 'adm', 'زيتون-جنين-2026');
  const freshAdmCookie = `jenin_session=${createSession(db.db, 'adm', new Date()).rawToken}`;
  const allowedUnlink = await app.request('/api/auth/google/link', {
    method: 'DELETE',
    headers: { origin: 'http://localhost', cookie: freshAdmCookie },
  });
  expect(allowedUnlink.status).toBe(200);
});

it('requires matching confirmationId to link a pending Google cookie on admin password-sign-in', async () => {
  const { app, sqlite, mkUser, google } = setup();
  mkUser('adm', 'admin', '+970599100009');
  await setAdminPassword(sqlite, 'adm', 'زيتون-جنين-2026');

  // 1) Without confirmation: signs in, does NOT link, deletes pending record and clears cookie
  const firstRes = await google('adm-pending-1');
  const firstCookie = cookiePair(firstRes, 'jenin_google_link');
  const firstBody = await firstRes.json() as { confirmationId?: string };
  expect(firstCookie).not.toBe('');
  expect(firstBody.confirmationId).toBeTruthy();

  const noConfirm = await app.request('/api/auth/password-sign-in', {
    method: 'POST',
    headers: { host: 'souqjenin.dpdns.org', 'content-type': 'application/json', cookie: firstCookie },
    body: JSON.stringify({ phone: '+970599100009', password: 'زيتون-جنين-2026' }),
  });
  expect(noConfirm.status).toBe(200);
  const noConfirmJson = await noConfirm.json() as { user: { id: string; googleLinked: boolean }; googleLinkOutcome?: string };
  expect(noConfirmJson.user).toMatchObject({ id: 'adm', googleLinked: false });
  expect(noConfirmJson.googleLinkOutcome).toBeUndefined();
  expect(sqlite.prepare('SELECT COUNT(*) FROM pending_google_links').pluck().get()).toBe(0);
  expect(noConfirm.headers.getSetCookie().some((c) => c.startsWith('jenin_google_link=;'))).toBe(true);

  // 2) With mismatched confirmationId: signs in, does NOT link, deletes pending record
  const secondRes = await google('adm-pending-2');
  const secondCookie = cookiePair(secondRes, 'jenin_google_link');
  const mismatch = await app.request('/api/auth/password-sign-in', {
    method: 'POST',
    headers: { host: 'souqjenin.dpdns.org', 'content-type': 'application/json', cookie: secondCookie },
    body: JSON.stringify({
      phone: '+970599100009',
      password: 'زيتون-جنين-2026',
      linkPendingGoogleConfirmation: firstBody.confirmationId,
    }),
  });
  expect(mismatch.status).toBe(200);
  const mismatchJson = await mismatch.json() as { user: { id: string; googleLinked: boolean }; googleLinkOutcome?: string };
  expect(mismatchJson.user).toMatchObject({ id: 'adm', googleLinked: false });
  expect(mismatchJson.googleLinkOutcome).toBeUndefined();
  expect(sqlite.prepare('SELECT COUNT(*) FROM pending_google_links').pluck().get()).toBe(0);

  // 3) With matching confirmationId: links pending Google account
  const thirdRes = await google('adm-pending-3');
  const thirdCookie = cookiePair(thirdRes, 'jenin_google_link');
  const thirdBody = await thirdRes.json() as { confirmationId: string };
  const confirmed = await app.request('/api/auth/password-sign-in', {
    method: 'POST',
    headers: { host: 'souqjenin.dpdns.org', 'content-type': 'application/json', cookie: thirdCookie },
    body: JSON.stringify({
      phone: '+970599100009',
      password: 'زيتون-جنين-2026',
      linkPendingGoogleConfirmation: thirdBody.confirmationId,
    }),
  });
  expect(confirmed.status).toBe(200);
  expect(await confirmed.json()).toMatchObject({
    user: { id: 'adm', googleLinked: true, needsPassword: false },
    googleLinkOutcome: 'linked',
  });
});

it('lets a Google-only admin set a first password without currentPassword, unlink Google, and sign in with password', async () => {
  const { app, mkUser, google } = setup();
  const admCookie = mkUser('adm_first_pw', 'admin', '+970599100019');
  expect((await google('adm-first-tok', admCookie)).status).toBe(200);

  const setPw = await app.request('/api/auth/password', {
    method: 'POST',
    headers: { origin: 'http://localhost', host: 'souqjenin.dpdns.org', 'content-type': 'application/json', cookie: admCookie },
    body: JSON.stringify({ password: 'زيتون-جنين-2026' }),
  });
  expect(setPw.status).toBe(200);

  const unlinkRes = await app.request('/api/auth/google/link', {
    method: 'DELETE',
    headers: { origin: 'http://localhost', host: 'souqjenin.dpdns.org', cookie: admCookie },
  });
  expect(unlinkRes.status).toBe(200);

  const signIn = await app.request('/api/auth/password-sign-in', {
    method: 'POST',
    headers: { host: 'souqjenin.dpdns.org', 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '+970599100019', password: 'زيتون-جنين-2026' }),
  });
  expect(signIn.status).toBe(200);
  expect(await signIn.json()).toMatchObject({ user: { id: 'adm_first_pw', googleLinked: false, hasPassword: true } });
});

it('preserves google_accounts on promotion of verified accounts but clears them for unverified accounts', async () => {
  const { sqlite, mkUser, google } = setup();
  const nowIso = new Date().toISOString();

  // Verified user promoted via addAdmin keeps Google link
  const verifiedCookie = mkUser('u_ver', 'user', '+970599100031', true);
  expect((await google('ver-tok', verifiedCookie)).status).toBe(200);
  addAdmin(sqlite, { phone: '+970599100031', name: 'u_ver' }, nowIso);
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts WHERE user_id = ?').pluck().get('u_ver')).toBe(1);

  // Unverified user promoted via addAdmin has Google link cleared
  mkUser('u_unv', 'user', '+970599100032', false);
  sqlite.prepare('INSERT INTO google_accounts (subject, user_id) VALUES (?, ?)').run('sub-unv', 'u_unv');
  addAdmin(sqlite, { phone: '+970599100032', name: 'u_unv' }, nowIso);
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts WHERE user_id = ?').pluck().get('u_unv')).toBe(0);

  // Verified user promoted via ensureBootstrapAdmin keeps Google link
  const bootVerCookie = mkUser('u_boot_v', 'user', '+970599100033', true);
  expect((await google('boot-v-tok', bootVerCookie)).status).toBe(200);
  ensureBootstrapAdmin(sqlite, '+970599100033', nowIso);
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts WHERE user_id = ?').pluck().get('u_boot_v')).toBe(1);

  // Unverified user promoted via ensureBootstrapAdmin has Google link cleared
  mkUser('u_boot_u', 'user', '+970599100034', false);
  sqlite.prepare('INSERT INTO google_accounts (subject, user_id) VALUES (?, ?)').run('sub-boot-u', 'u_boot_u');
  ensureBootstrapAdmin(sqlite, '+970599100034', nowIso);
  expect(sqlite.prepare('SELECT COUNT(*) FROM google_accounts WHERE user_id = ?').pluck().get('u_boot_u')).toBe(0);
});
