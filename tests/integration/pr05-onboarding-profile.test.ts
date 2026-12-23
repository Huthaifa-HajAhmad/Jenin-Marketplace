import fs from 'node:fs';
import { expect, it, onTestFinished } from 'vitest';
import { createIsolatedNotificationApp, extractCookie, type IsolatedHandle } from './dv05b-test-helpers';

function setup() {
  const handles: IsolatedHandle[] = [];
  const { app, bundle: { sqlite } } = createIsolatedNotificationApp(handles);
  onTestFinished(() => {
    sqlite.close();
    fs.rmSync(handles[0]!.tmpDir, { recursive: true, force: true });
  });
  const post = (url: string, body: unknown, cookie = '') =>
    app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) });
  /** Signs in with only the phone and code, the way the onboarding's confirm step does. */
  const signIn = async (phone: string, extra: Record<string, unknown> = {}) => {
    const { devCode } = (await (await post('/api/auth/request-otp', { phone })).json()) as { devCode: string };
    const res = await post('/api/auth/verify-otp', { phone, code: devCode, ...extra });
    const body = (await res.json()) as { user: { aliasName: string; area: string; isAdultConfirmed: boolean } };
    return { status: res.status, user: body.user, cookie: extractCookie(res) };
  };
  return { app, post, signIn };
}

it('signs a new visitor in before the age question, but keeps the account limited until it is answered', async () => {
  const { app, post, signIn } = setup();
  const { status, user, cookie } = await signIn('+970599777301');
  expect(status).toBe(200);
  expect(user.isAdultConfirmed).toBe(false);
  expect((await app.request('/api/favorites', { headers: { cookie } })).status).toBe(403);

  expect((await post('/api/auth/profile', { aliasName: 'أم محمد', area: 'قباطية', isAdultConfirmed: false }, cookie)).status).toBe(400);
  expect((await post('/api/auth/profile', { aliasName: 'واتس 0599111222', area: 'قباطية', isAdultConfirmed: true }, cookie)).status).toBe(400);
  const saved = await post('/api/auth/profile', { aliasName: 'أم محمد', area: 'قباطية', isAdultConfirmed: true }, cookie);
  expect(saved.status).toBe(200);
  expect(((await saved.json()) as { user: unknown }).user).toMatchObject({ aliasName: 'أم محمد', area: 'قباطية', isAdultConfirmed: true });
  expect((await app.request('/api/favorites', { headers: { cookie } })).status).toBe(200);
});

it('needs a session to save the profile', async () => {
  const { post } = setup();
  expect((await post('/api/auth/profile', { aliasName: 'أم محمد', area: 'قباطية', isAdultConfirmed: true })).status).toBe(401);
});

it('keeps a returning member’s name, town and age confirmation when they sign in again', async () => {
  const { signIn } = setup();
  await signIn('+970599777302', { aliasName: 'أم محمد', area: 'قباطية', isAdultConfirmed: true });
  const again = await signIn('+970599777302');
  expect(again.user).toMatchObject({ aliasName: 'أم محمد', area: 'قباطية', isAdultConfirmed: true });
});

it('refuses to change the public name once the profile step is done, so renaming still needs a fresh sign-in', async () => {
  const { post, signIn } = setup();
  const { cookie } = await signIn('+970599777303', { aliasName: 'أم محمد', area: 'قباطية', isAdultConfirmed: true });
  expect((await post('/api/auth/profile', { aliasName: 'إدارة سوق جنين', area: 'جنين', isAdultConfirmed: true }, cookie)).status).toBe(409);
});
