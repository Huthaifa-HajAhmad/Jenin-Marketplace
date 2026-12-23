import { describe, expect, it, onTestFinished } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';

function makeFixture() {
  const bundle = openDatabase(':memory:');
  onTestFinished(() => {
    bundle.sqlite.close();
  });
  const now = new Date('2026-12-20T10:00:00.000Z');
  const app = createApp({
    ...bundle,
    now: () => now,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('data/uploads'),
  });

  const insertUser = (id: string, phoneE164: string, aliasName: string, area: string, role: 'user' | 'staff' | 'admin' = 'user') => {
    bundle.db.insert(users).values({
      id,
      phoneE164,
      phoneVerified: true,
      aliasName,
      area,
      isAdultConfirmed: true,
      role,
      createdAt: now.toISOString(),
    }).run();
  };

  insertUser('usr_admin', '+970599000001', 'مشرف المنصة', 'جنين', 'admin');
  insertUser('usr_staff', '+970599000002', 'موظف المنصة', 'جنين', 'staff');
  insertUser('usr_member', '+970599111222', 'عضو عادي', 'قباطية', 'user');
  insertUser('usr_deleted', 'deleted-usr_deleted', 'سارة المحذوفة', 'جنين', 'user');
  insertUser('usr_literal', '+970599888111', 'نسبة 100% خصم_خاص', 'اليامون', 'user');

  for (let i = 1; i <= 25; i += 1) {
    const suffix = String(i).padStart(3, '0');
    insertUser(`usr_sara_${suffix}`, `+970597000${suffix}`, `سارة رقم ${suffix}`, 'جنين', 'user');
  }

  const signIn = async (phone: string) => {
    const reqRes = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const { devCode } = (await reqRes.json()) as { devCode: string };
    const verifyRes = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, code: devCode, isAdultConfirmed: true }),
    });
    return verifyRes.headers.get('set-cookie')!.split(';')[0]!;
  };

  return { app, signIn };
}

describe('GET /api/admin/buyers/search', () => {
  it('rejects guests and regular members', async () => {
    const { app, signIn } = makeFixture();
    const guestRes = await app.request('/api/admin/buyers/search?q=سارة');
    expect(guestRes.status).toBe(401);

    const memberCookie = await signIn('+970599111222');
    const memberRes = await app.request('/api/admin/buyers/search?q=سارة', {
      headers: { cookie: memberCookie },
    });
    expect(memberRes.status).toBe(403);
  });

  it('lets staff search by display name or phone (including Arabic digits) and returns only minimal masked fields', async () => {
    const { app, signIn } = makeFixture();
    const staffCookie = await signIn('+970599000002');

    const byName = await app.request('/api/admin/buyers/search?q=سارة', {
      headers: { cookie: staffCookie },
    });
    expect(byName.status).toBe(200);
    const nameData = (await byName.json()) as { items: Array<Record<string, unknown>> };
    expect(nameData.items.length).toBeGreaterThan(0);
    expect(nameData.items.length).toBeLessThanOrEqual(20);
    expect(nameData.items.some((item) => item.id === 'usr_deleted')).toBe(false);

    for (const item of nameData.items) {
      expect(Object.keys(item).sort()).toEqual(['aliasName', 'area', 'id', 'phoneMasked']);
      expect(String(item.phoneMasked)).toContain('***');
      expect(String(item.phoneMasked)).not.toMatch(/^\+970597000\d{3}$/);
    }

    const byPhone = await app.request('/api/admin/buyers/search?q=' + encodeURIComponent('٠599111222'), {
      headers: { cookie: staffCookie },
    });
    expect(byPhone.status).toBe(200);
    const phoneData = (await byPhone.json()) as { items: Array<{ id: string; aliasName: string; area: string; phoneMasked: string }> };
    expect(phoneData.items).toHaveLength(1);
    expect(phoneData.items[0]?.id).toBe('usr_member');
    expect(phoneData.items[0]?.aliasName).toBe('عضو عادي');
    expect(phoneData.items[0]?.area).toBe('قباطية');
    expect(phoneData.items[0]?.phoneMasked).not.toContain('111222');
  });

  it('finds a name typed with different Arabic letter forms', async () => {
    const { app, signIn } = makeFixture();
    const cookie = await signIn('+970599000002');
    const search = async (q: string) => {
      const res = await app.request('/api/admin/buyers/search?q=' + encodeURIComponent(q), { headers: { cookie } });
      return ((await res.json()) as { items: Array<{ id: string }> }).items.map((item) => item.id);
    };
    expect(await search('ساره رقم 007')).toEqual(['usr_sara_007']);
    expect(await search('00970599111222')).toEqual(['usr_member']);
    // Zeros in the middle of a number are part of what staff typed.
    expect(await search('007')).toEqual(['usr_sara_007']);
    expect(await search('0004')).toEqual(['usr_sara_004']);
  });

  it('treats % and _ as plain text and ignores short queries', async () => {
    const { app, signIn } = makeFixture();
    const adminCookie = await signIn('+970599000001');

    const shortRes = await app.request('/api/admin/buyers/search?q=س', {
      headers: { cookie: adminCookie },
    });
    expect(shortRes.status).toBe(200);
    expect((await shortRes.json()).items).toEqual([]);

    const wildPct = await app.request('/api/admin/buyers/search?q=' + encodeURIComponent('%%'), {
      headers: { cookie: adminCookie },
    });
    expect(wildPct.status).toBe(200);
    expect((await wildPct.json()).items).toEqual([]);

    const wildUnderscore = await app.request('/api/admin/buyers/search?q=' + encodeURIComponent('__'), {
      headers: { cookie: adminCookie },
    });
    expect(wildUnderscore.status).toBe(200);
    expect((await wildUnderscore.json()).items).toEqual([]);

    const literalPct = await app.request('/api/admin/buyers/search?q=' + encodeURIComponent('100%'), {
      headers: { cookie: adminCookie },
    });
    expect(literalPct.status).toBe(200);
    const literalItems = (await literalPct.json()).items as Array<{ id: string }>;
    expect(literalItems.map((i) => i.id)).toEqual(['usr_literal']);

    const literalUnderscore = await app.request('/api/admin/buyers/search?q=' + encodeURIComponent('خصم_خاص'), {
      headers: { cookie: adminCookie },
    });
    expect(literalUnderscore.status).toBe(200);
    const underItems = (await literalUnderscore.json()).items as Array<{ id: string }>;
    expect(underItems.map((i) => i.id)).toEqual(['usr_literal']);
  });
});
