import { expect, it, onTestFinished } from 'vitest';
import type { AdminsResponse } from '../../src/shared/contracts/admins';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { openDatabase } from '../../src/server/db/connection';
import { createApp } from '../../src/server/http/app';
import { ensureBootstrapAdmin, issueInvite } from '../../src/server/services/invitations';

const OWNER = '+970599000001';
const TOKEN = 'admins-test-bootstrap-secret';

async function fixture() {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const app = createApp({
    ...db,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('data/uploads'),
    config: { inviteOnly: true, staffWhatsapp: '970599111222', adminPhone: OWNER, adminBootstrapToken: TOKEN },
  });
  ensureBootstrapAdmin(db.sqlite, OWNER, new Date().toISOString());

  const call = async (method: string, path: string, cookie = '', body?: unknown, invitation = '') => app.request(path, {
    method, headers: { 'Content-Type': 'application/json', cookie, 'X-Invitation': invitation }, body: body === undefined ? undefined : JSON.stringify(body),
  });

  /** Signs in like a real person: ask with the number, have it confirmed, then open the session. */
  async function signIn(phone: string, confirm: (reference: string) => Promise<Response>, invitation = '') {
    const asked = await call('POST', '/api/auth/request-otp', '', { phone }, invitation);
    const { reference } = await asked.json() as { reference: string };
    expect((await confirm(reference)).status).toBe(200);
    const opened = await call('POST', '/api/auth/verify-otp', asked.headers.get('set-cookie')!.split(';')[0], { phone }, invitation);
    expect(opened.status).toBe(200);
    return opened.headers.getSetCookie().find((c) => c.startsWith('jenin_session='))!.split(';')[0]!;
  }
  const owner = await signIn(OWNER, (reference) => call('POST', '/api/auth/bootstrap-confirm', '', { reference, token: TOKEN }));
  const confirmedByOwner = (phone: string) => (reference: string) =>
    call('POST', '/api/admin/phone-confirmations', owner, { reference, senderPhone: phone });

  return {
    sqlite: db.sqlite, call, owner,
    signInAs: (phone: string, invitation?: string) => signIn(phone, confirmedByOwner(phone), invitation),
    add: (body: unknown, cookie = owner) => call('POST', '/api/admin/admins', cookie, body),
    admins: async (cookie = owner) => (await (await call('GET', '/api/admin/admins', cookie)).json() as AdminsResponse).items,
  };
}

it('lets an admin add a new number, which can then sign in without an invitation and run the dashboard', async () => {
  const { call, add, admins, signInAs } = await fixture();
  expect((await add({ phone: '0599 777 666', name: 'ليلى' })).status).toBe(201);
  expect(await admins()).toMatchObject([
    { phoneE164: OWNER, isYou: true, isPrimary: true },
    { phoneE164: '+970599777666', name: 'ليلى', isYou: false, isPrimary: false },
  ]);

  const layla = await signInAs('+970599777666');
  // The new admin confirms their own name and age first, like every new member.
  expect((await call('GET', '/api/admin/admins', layla)).status).toBe(403);
  expect((await call('POST', '/api/auth/profile', layla, { aliasName: 'ليلى', area: 'جنين', isAdultConfirmed: true })).status).toBe(200);
  expect((await admins(layla)).find((admin) => admin.isYou)?.name).toBe('ليلى');
});

it('makes an existing member an admin under either country code, and keeps their name', async () => {
  const { sqlite, add, admins, signInAs } = await fixture();
  await signInAs('+970599777666', issueInvite(sqlite).token);
  sqlite.prepare("UPDATE users SET alias_name = 'سارة' WHERE phone_e164 = '+970599777666'").run();
  expect((await add({ phone: '+972599777666', name: 'اسم آخر' })).status).toBe(201);
  expect(await admins()).toMatchObject([{ phoneE164: OWNER }, { phoneE164: '+970599777666', name: 'سارة' }]);
  expect((await add({ phone: '0599777666', name: 'سارة' })).status).toBe(409);
});

it('removes an admin at once, but never yourself or the number set on the server', async () => {
  const { call, owner, add, admins, signInAs } = await fixture();
  await add({ phone: '0599777666', name: 'ليلى' });
  const layla = await signInAs('+970599777666');
  await call('POST', '/api/auth/profile', layla, { aliasName: 'ليلى', area: 'جنين', isAdultConfirmed: true });
  const [primary, second] = await admins();
  const remove = (id: string, cookie: string) => call('DELETE', `/api/admin/admins/${id}`, cookie);

  expect((await remove(primary!.id, layla)).status).toBe(409);
  expect((await remove(second!.id, layla)).status).toBe(409);
  expect((await remove(second!.id, owner)).status).toBe(200);
  expect((await call('GET', '/api/admin/orders', layla)).status).toBe(403);
  expect(await admins()).toHaveLength(1);
  expect((await remove(second!.id, owner)).status).toBe(404);
});

it('refuses staff, members and visitors, and explains a wrong number', async () => {
  const { sqlite, call, add, signInAs } = await fixture();
  const member = await signInAs('+970599777666', issueInvite(sqlite).token);
  sqlite.prepare("UPDATE users SET is_adult_confirmed = 1, role = 'staff' WHERE phone_e164 = '+970599777666'").run();
  const body = { phone: '0599777666', name: 'ليلى' };
  expect((await add(body, member)).status).toBe(403);
  expect((await call('GET', '/api/admin/admins', member)).status).toBe(403);
  expect((await add(body, '')).status).toBe(403);

  const wrong = await add({ phone: '12345', name: 'ليلى' });
  expect(wrong.status).toBe(400);
  expect((await wrong.json() as { error: string }).error).toContain('0591234567');
});
