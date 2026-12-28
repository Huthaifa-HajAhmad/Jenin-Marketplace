import { expect, it, onTestFinished, vi } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { StaffChallengePhoneAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { serverSettings } from '../../src/server/settings';
import { users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureInvited } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';

const verify = vi.hoisted(() => vi.fn());
vi.mock('google-auth-library', () => ({ OAuth2Client: class { verifyIdToken = verify; } }));

function fixture(enabled = true) {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const app = createApp({
    ...db, otpProvider: new StaffChallengePhoneAdapter(), imageStorage: new LocalDiskImageStorage('.'),
    config: { inviteOnly: true, googleClientId: enabled ? 'pilot.apps.googleusercontent.com' : undefined },
  });
  const account = (id: string, role: 'user' | 'admin' = 'user') => {
    const createdAt = new Date().toISOString();
    db.db.insert(users).values({ id, role, aliasName: id, phoneE164: '+97059900000' + id, phoneVerified: true, isAdultConfirmed: true, createdAt }).run();
    ensureInvited(db.sqlite, id, '', createdAt);
    return 'jenin_session=' + createSession(db.db, id, new Date()).rawToken;
  };
  verify.mockReset().mockResolvedValue({ getPayload: () => ({ sub: 'stable-id' }) });
  const send = (cookie = '') => app.request('/api/auth/google' + (cookie ? '/link' : ''), {
    method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie },
    body: JSON.stringify({ credential: 'signed-token' }),
  });
  return { send, account, sqlite: db.sqlite };
}

it('requires a verified member before linking, then signs in without a second phone request', async () => {
  const { account, send, sqlite } = fixture();
  expect((await send()).status).toBe(404);
  expect((await send(account('1'))).status).toBe(200);
  expect(verify).toHaveBeenCalledWith({ idToken: 'signed-token', audience: 'pilot.apps.googleusercontent.com' });
  const response = await send();
  expect(response.headers.get('set-cookie')).toContain('jenin_session=');
  expect(await response.json()).toMatchObject({ user: { id: '1', googleLinked: true } });
  expect((await send(account('2'))).status).toBe(409);
  sqlite.exec("UPDATE pilot_invitations SET revoked_at='today' WHERE user_id='1'");
  expect((await send()).status).toBe(403);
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
