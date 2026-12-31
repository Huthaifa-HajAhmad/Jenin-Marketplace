import { afterEach, expect, it, vi } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { users } from '../../src/server/db/schema';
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
