import { setAdminPassword } from '../../src/server/services/admin-password';
import type { openDatabase } from '../../src/server/db/connection';
import type { createApp } from '../../src/server/http/app';

export const ADMIN_PASSWORD = 'زيتون-جنين-2026';

type Sqlite = ReturnType<typeof openDatabase>['sqlite'];

/** Gives this admin a password, signs in with it, and returns the session cookie. */
export async function signInAdmin(app: ReturnType<typeof createApp>, sqlite: Sqlite, phone: string): Promise<string> {
  const id = sqlite.prepare<[string], string>('SELECT id FROM users WHERE phone_e164 = ?').pluck().get(phone)!;
  await setAdminPassword(sqlite, id, ADMIN_PASSWORD);
  const response = await app.request('/api/auth/password-sign-in', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, password: ADMIN_PASSWORD }),
  });
  if (response.status !== 200) throw new Error(`Admin sign-in failed with ${response.status}`);
  return response.headers.getSetCookie().find((c) => c.startsWith('jenin_session='))!.split(';')[0]!;
}
