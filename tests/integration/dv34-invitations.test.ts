import { expect, it } from 'vitest';
import { openDatabase } from '../../src/server/db/connection';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { createApp } from '../../src/server/http/app';
import { serverSettings } from '../../src/server/settings';
import { issueInvite, lookupInvite, revokeInvite } from '../../src/server/services/invitations';
import { deleteAccount } from '../../src/server/services/account-deletion';

it('keeps visible verification codes on the local machine with explicit invitation test consent', () => {
  expect(() => serverSettings({ HOST: '0.0.0.0' })).toThrow(/HOST/);
  expect(() => serverSettings({ INVITE_ONLY: 'true' })).toThrow(/DEV_OTP_VISIBLE/);
  const local = { INVITE_ONLY: 'true', DEV_OTP_VISIBLE: 'true' };
  expect(serverSettings(local).inviteOnly).toBe(true);
  expect(() => serverSettings({ ...local, HOST: '192.168.1.2' })).toThrow(/HOST/);
  expect(() => serverSettings({ NODE_ENV: 'production' })).toThrow(/INVITE_ONLY/);
});

function setup() {
  const { db, sqlite } = openDatabase(':memory:');
  const app = createApp({ db, sqlite, config: { inviteOnly: true },
    imageStorage: new LocalDiskImageStorage('data/uploads'),
    otpProvider: new DevPhoneVerificationAdapter() });
  function post(phone: string, invite = '', code?: string) {
    return app.request('/api/auth/' + (code ? 'verify-otp' : 'request-otp'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Invitation': invite },
      body: JSON.stringify({ phone, code, isAdultConfirmed: true }),
    });
  }
  return { sqlite, app, post };
}

const phone = '0599111222';

it('requires the same invitation that requested the code', async () => {
  const { sqlite, post } = setup();
  const first = issueInvite(sqlite);
  const second = issueInvite(sqlite);
  const { devCode } = await (await post(phone, first.token)).json();
  expect((await post(phone, second.token, devCode)).status).toBe(403);
  expect((await post(phone, first.token, devCode)).status).toBe(200);
  expect((await post(phone, first.token, devCode)).ok).toBe(false);
  sqlite.close();
});

it('caps one invitation at five requests even across different phones', async () => {
  const { sqlite, post } = setup();
  const { token } = issueInvite(sqlite);
  const requests = Array.from({ length: 6 }, (_, i) => post('059911122' + i, token));
  const results = await Promise.all(requests);
  expect(results.map(r => r.status).sort()).toEqual([200, 200, 200, 200, 200, 429]);
  sqlite.close();
});

it('keeps catalog, images and social previews private and rejects uninvited SMS requests', async () => {
  const { sqlite, app, post } = setup();
  expect((await app.request('/api/listings')).status).toBe(403);
  expect((await app.request('/uploads/sample.webp')).status).toBe(403);
  expect((await app.request('/items/sample', { headers: { Accept: 'text/html' } })).status).toBe(302);
  expect((await post(phone)).status).toBe(403);
  expect(sqlite.prepare('SELECT count(*) FROM otp_challenges').pluck().get()).toBe(0);
  sqlite.close();
});

it('claims once after verification and blocks active sessions and repeat sign-in on removal', async () => {
  const { sqlite, app, post } = setup();
  const { token, id } = issueInvite(sqlite);
  const { devCode } = await (await post(phone, token)).json();
  expect((await post(phone, '', devCode)).status).toBe(403);
  const verified = await post(phone, token, devCode);
  expect(verified.status).toBe(200);
  const headers = { cookie: verified.headers.get('set-cookie')!.split(';')[0]! };
  expect((await app.request('/api/listings', { headers })).status).toBe(200);
  expect((await post('0599111333', token)).status).toBe(403);
  expect((await post(phone)).status).toBe(200);
  revokeInvite(sqlite, id);
  expect((await app.request('/api/listings', { headers })).status).toBe(403);
  expect(await (await app.request('/api/auth/me', { headers })).json()).toEqual({ user: null, theme: 'olive', inviteOnly: true });
  expect((await post(phone)).status).toBe(403);
  sqlite.close();
});

it('rejects a pending code after the unclaimed invitation is revoked', async () => {
  const { sqlite, post } = setup();
  const { token, id } = issueInvite(sqlite);
  const { devCode } = await (await post(phone, token)).json();
  revokeInvite(sqlite, id);
  expect((await post(phone, token, devCode)).status).toBe(403);
  sqlite.close();
});

it('removes the claimed invitation when the participant deletes their account', async () => {
  const { sqlite, app, post } = setup();
  const { token } = issueInvite(sqlite);
  const { devCode } = await (await post(phone, token)).json();
  const verified = await post(phone, token, devCode);
  const response = await app.request('/api/auth/account', {
    method: 'DELETE', body: JSON.stringify({ confirm: true }),
    headers: { cookie: verified.headers.get('set-cookie')!.split(';')[0]! },
  });
  expect(response.status).toBe(200);
  expect(sqlite.prepare('SELECT COUNT(*) FROM pilot_invitations').pluck().get()).toBe(0);
  sqlite.close();
});

it('looks up invitation IDs by phone, allows verified deletion after revocation, and redacts audit phone numbers', async () => {
  const { sqlite, app, post } = setup();
  const { id, token } = issueInvite(sqlite);
  const { devCode } = await (await post(phone, token)).json();
  const verified = await post(phone, token, devCode);
  expect(verified.status).toBe(200);
  const { user } = await verified.json() as { user: { id: string } };
  sqlite.prepare(`INSERT INTO phone_confirmation_audit
    (id, challenge_id, phone_e164, staff_actor, evidence_note, confirmed_at)
    VALUES ('pca_1', 'otp_1', '+970599111222', 'op-a', 'ok', '2026-12-20T12:00:00.000Z')`).run();

  const found = lookupInvite(sqlite, '0599111222');
  expect(found).toMatchObject({ userId: user.id, role: 'user', phoneE164: '+970599111222', invitationId: id });
  expect(Object.keys(found!)).not.toContain('tokenHash');

  expect(revokeInvite(sqlite, found!.invitationId!)).toBe(1);
  expect(lookupInvite(sqlite, '+970599111222')?.invitationId).toBeNull();
  expect(lookupInvite(sqlite, '+972599111222')?.phoneE164).toBe('+970599111222');
  expect(lookupInvite(sqlite, '+972599000999')).toBeNull();

  // Revoked user has no session, so operator deletion runs directly through deleteAccount.
  expect(deleteAccount(sqlite, found!.userId, '2026-12-21T09:00:00.000Z')).toBe(true);
  expect(sqlite.prepare('SELECT phone_e164 FROM phone_confirmation_audit WHERE id = ?').pluck().get('pca_1'))
    .toBe('deleted-' + found!.userId);
  void app;
  sqlite.close();
});

it('requires a claimed invitation for staff/admin routes in invite-only mode', async () => {
  const { sqlite, app, post } = setup();
  const { id, token } = issueInvite(sqlite);
  const { devCode } = await (await post(phone, token)).json();
  const verified = await post(phone, token, devCode);
  const { user } = await verified.json() as { user: { id: string } };
  const headers = { cookie: verified.headers.get('set-cookie')!.split(';')[0]! };
  sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id);
  expect((await app.request('/api/admin/orders', { headers })).status).toBe(200);
  revokeInvite(sqlite, id);
  expect((await app.request('/api/admin/orders', { headers })).status).toBe(403);
  sqlite.close();
});
