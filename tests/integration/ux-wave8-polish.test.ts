import { afterEach, expect, it, vi } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { checkoutSessions, orders, users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureInvited } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';
import { upsertPushSubscription } from '../../src/server/services/push-subscription-service';

const mocks = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  getTokenInfo: vi.fn(),
}));

vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken = mocks.verifyIdToken;
    getTokenInfo = mocks.getTokenInfo;
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  mocks.verifyIdToken.mockReset();
  mocks.getTokenInfo.mockReset();
});

function setup() {
  const db = openDatabase(':memory:');
  const now = () => new Date('2026-12-31T10:00:00.000Z');
  const app = createApp({
    ...db,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    now,
    config: {
      inviteOnly: false,
      trustProxy: true,
      googleClientId: 'pilot.apps.googleusercontent.com',
    },
  });
  const makeUser = (id: string, phone: string) => {
    const createdAt = now().toISOString();
    db.db.insert(users).values({
      id,
      role: 'user',
      aliasName: id,
      phoneE164: phone,
      phoneVerified: true,
      isAdultConfirmed: true,
      createdAt,
    }).run();
    ensureInvited(db.sqlite, id, '', createdAt);
    return `jenin_session=${createSession(db.db, id, now()).rawToken}`;
  };
  return { app, db, sqlite: db.sqlite, now, makeUser };
}

it('returns a helpful Arabic message for .invalid Chromium push endpoints', () => {
  const { sqlite, now, makeUser } = setup();
  try {
    makeUser('u_push', '+970599111001');
    const res = upsertPushSubscription(
      sqlite,
      'u_push',
      {
        endpoint: 'https://permanently-removed.invalid/wp/abc',
        keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22) },
      },
      now(),
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(400);
      expect(res.error).toContain('هذا المتصفح يعطّل خدمة الإشعارات الفورية');
    }
  } finally {
    sqlite.close();
  }
});

it('signs in, creates pending signup, and links verified accounts via Google accessToken', async () => {
  const { app, sqlite, makeUser } = setup();
  try {
    const cookie = makeUser('u_link', '+970599111002');
    mocks.getTokenInfo.mockResolvedValue({
      aud: 'pilot.apps.googleusercontent.com',
      sub: 'goog_sub_1',
      email: 'sara@example.com',
      email_verified: true,
      expiry_date: Date.parse('2026-12-31T11:00:00.000Z'),
      scopes: ['openid', 'email', 'profile'],
    });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      sub: 'goog_sub_1',
      name: 'سارة',
      email: 'sara@example.com',
      email_verified: true,
    })));

    // Unlinked account starts pending signup with name & email
    const signupRes = await app.request('/api/auth/google', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'valid-access-token' }),
    });
    expect(signupRes.status).toBe(200);
    const signupBody = await signupRes.json() as Record<string, unknown>;
    expect(signupBody).toMatchObject({
      pendingLink: true,
      pendingMode: 'signup',
      googleLabel: 'sara@example.com',
      suggestedName: 'سارة',
    });

    // Verified member links Google with accessToken
    const linkRes = await app.request('/api/auth/google/link', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie },
      body: JSON.stringify({ accessToken: 'valid-access-token' }),
    });
    expect(linkRes.status).toBe(200);
    expect(await linkRes.json()).toEqual({ linked: true });

    // Linked member signs straight in
    const signInRes = await app.request('/api/auth/google', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'valid-access-token' }),
    });
    expect(signInRes.status).toBe(200);
    const signInBody = await signInRes.json() as { user: { id: string } };
    expect(signInBody.user.id).toBe('u_link');
  } finally {
    sqlite.close();
  }
});

it('rejects accessToken with wrong aud, missing sub, expired expiry_date, or mismatched userinfo sub', async () => {
  const { app, sqlite } = setup();
  try {
    const cases = [
      {
        name: 'wrong aud',
        info: { aud: 'other.apps.googleusercontent.com', sub: 's1', expiry_date: Date.parse('2026-12-31T11:00:00.000Z') },
        userinfo: { sub: 's1' },
      },
      {
        name: 'missing sub',
        info: { aud: 'pilot.apps.googleusercontent.com', expiry_date: Date.parse('2026-12-31T11:00:00.000Z') },
        userinfo: { sub: 's1' },
      },
      {
        name: 'expired token',
        info: { aud: 'pilot.apps.googleusercontent.com', sub: 's1', expiry_date: Date.parse('2026-12-31T09:59:59.000Z') },
        userinfo: { sub: 's1' },
      },
      {
        name: 'userinfo sub mismatch',
        info: { aud: 'pilot.apps.googleusercontent.com', sub: 's1', expiry_date: Date.parse('2026-12-31T11:00:00.000Z') },
        userinfo: { sub: 'attacker_sub' },
      },
    ];
    for (const testCase of cases) {
      mocks.getTokenInfo.mockResolvedValueOnce(testCase.info);
      vi.stubGlobal('fetch', vi.fn(async () => Response.json(testCase.userinfo)));
      const res = await app.request('/api/auth/google', {
        method: 'POST',
        headers: { origin: 'http://localhost', 'content-type': 'application/json' },
        body: JSON.stringify({ accessToken: 'bad-token' }),
      });
      expect(res.status, testCase.name).toBe(401);
    }
  } finally {
    sqlite.close();
  }
});

it('rejects accessToken on HTTP 401/403/400/malformed userinfo, non-finite/missing expiry, and azp mismatch; allows transient 503/network fallback', async () => {
  const { app, sqlite } = setup();
  try {
    const validInfo = {
      aud: 'pilot.apps.googleusercontent.com',
      sub: 's1',
      email: 'ok@example.com',
      email_verified: true,
      expiry_date: Date.parse('2026-12-31T11:00:00.000Z'),
    };
    const rejectCases: Array<{ name: string; info: Record<string, unknown>; fetchImpl: () => Promise<Response> }> = [
      {
        name: 'userinfo 302 redirect',
        info: validInfo,
        fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://evil.example' } }),
      },
      {
        name: 'userinfo 304 not modified',
        info: validInfo,
        fetchImpl: async () => new Response(null, { status: 304 }),
      },
      {
        name: 'userinfo 204 no content',
        info: validInfo,
        fetchImpl: async () => new Response(null, { status: 204 }),
      },
      {
        name: 'userinfo 401',
        info: validInfo,
        fetchImpl: async () => new Response('unauthorized', { status: 401 }),
      },
      {
        name: 'userinfo 403',
        info: validInfo,
        fetchImpl: async () => new Response('forbidden', { status: 403 }),
      },
      {
        name: 'userinfo malformed json',
        info: validInfo,
        fetchImpl: async () => new Response('{bad', { status: 200, headers: { 'content-type': 'application/json' } }),
      },
      {
        name: 'NaN expiry_date',
        info: { ...validInfo, expiry_date: Number.NaN },
        fetchImpl: async () => Response.json({ sub: 's1' }),
      },
      {
        name: 'undefined expiry_date',
        info: { aud: validInfo.aud, sub: validInfo.sub },
        fetchImpl: async () => Response.json({ sub: 's1' }),
      },
      {
        name: 'accessToken azp mismatch',
        info: { ...validInfo, azp: 'other.apps.googleusercontent.com' },
        fetchImpl: async () => Response.json({ sub: 's1' }),
      },
    ];
    for (const tc of rejectCases) {
      mocks.getTokenInfo.mockResolvedValueOnce(tc.info);
      vi.stubGlobal('fetch', vi.fn(tc.fetchImpl));
      const res = await app.request('/api/auth/google', {
        method: 'POST',
        headers: { origin: 'http://localhost', 'content-type': 'application/json' },
        body: JSON.stringify({ accessToken: 'probe' }),
      });
      expect(res.status, tc.name).toBe(401);
    }

    // ID token azp mismatch rejected
    mocks.verifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({ sub: 's1', azp: 'other.apps.googleusercontent.com' }),
    });
    const badIdRes = await app.request('/api/auth/google', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json' },
      body: JSON.stringify({ credential: 'bad-azp-id-token' }),
    });
    expect(badIdRes.status).toBe(401);

    // Transient 503 and network failure keep validated tokenInfo identity
    mocks.getTokenInfo.mockResolvedValueOnce(validInfo);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('unavailable', { status: 503 })));
    const s503 = await app.request('/api/auth/google', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'valid-503' }),
    });
    expect(s503.status).toBe(200);

    mocks.getTokenInfo.mockResolvedValueOnce(validInfo);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network down'); }));
    const sNet = await app.request('/api/auth/google', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'valid-net' }),
    });
    expect(sNet.status).toBe(200);
  } finally {
    sqlite.close();
  }
});

it('returns cross-page groupOrderCount on GET /api/admin/orders so consolidated pickups stay labelled across pagination', async () => {
  const { app, db, sqlite, now, makeUser } = setup();
  try {
    makeUser('u_buyer', '+970599111010');
    makeUser('u_sel1', '+970599111011');
    makeUser('u_sel2', '+970599111012');
    const createdAt = now().toISOString();
    db.db.insert(users).values({
      id: 'u_admin',
      role: 'admin',
      aliasName: 'إدارة',
      phoneE164: '+970599111099',
      phoneVerified: true,
      isAdultConfirmed: true,
      createdAt,
    }).run();
    ensureInvited(sqlite, 'u_admin', '', createdAt);
    const adminCookie = `jenin_session=${createSession(db.db, 'u_admin', now()).rawToken}`;

    db.db.insert(checkoutSessions).values({
      id: 'cs_split_page',
      buyerId: 'u_buyer',
      fulfillmentMethod: 'hub_delivery',
      status: 'submitted',
      quotedDeliveryFeeAgorot: 2000,
      itemsSnapshotJson: '[]',
      expiresAt: createdAt,
      createdAt,
      updatedAt: createdAt,
    }).run();

    const base = {
      checkoutGroupId: 'grp_split_page',
      checkoutSessionId: 'cs_split_page',
      buyerId: 'u_buyer',
      sellerChannel: 'personal' as const,
      serviceMode: 'self' as const,
      fulfillmentMethod: 'hub_delivery' as const,
      status: 'ready_for_handover' as const,
      custodyStatus: 'at_hub' as const,
      paymentStatus: 'outstanding' as const,
      subtotalAgorot: 5000,
      deliveryFeeAgorot: 2000,
      commissionRateBps: 500,
      commissionAgorot: 250,
      sellerProceedsAgorot: 4750,
      confirmByAt: createdAt,
      readyByAt: createdAt,
      createdAt,
      updatedAt: createdAt,
    };
    db.db.insert(orders).values([
      { ...base, id: 'ord_p1', sellerId: 'u_sel1' },
      { ...base, id: 'ord_p2', sellerId: 'u_sel2' },
    ]).run();

    const res = await app.request('/api/admin/orders?state=open&limit=1&offset=0', {
      headers: { cookie: adminCookie },
    });
    expect(res.status).toBe(200);
    const body = await res.json() as { total: number; items: Array<{ id: string; groupOrderCount?: number }> };
    expect(body.total).toBe(2);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.groupOrderCount).toBe(2);
  } finally {
    sqlite.close();
  }
});

it('rate-limits Google token verification before invoking Google APIs', async () => {
  const { app, sqlite } = setup();
  try {
    mocks.getTokenInfo.mockRejectedValue(new Error('invalid'));
    let lastStatus = 200;
    for (let i = 0; i < 31; i += 1) {
      const res = await app.request('/api/auth/google', {
        method: 'POST',
        headers: { origin: 'http://localhost', 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.42' },
        body: JSON.stringify({ accessToken: 'probe-token' }),
      });
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
    expect(mocks.getTokenInfo).toHaveBeenCalledTimes(30);
  } finally {
    sqlite.close();
  }
});
