// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Layout } from '../../src/web/components/Layout';
import { clearCheckoutHold, registerCheckoutHold } from '../../src/web/lib/checkout-hold';
import {
  ApiError,
  WAKE_UP_MESSAGE_AR,
  apiFetch,
  clearInviteToken,
  clearPendingPhoneState,
  readInviteToken,
  readPendingPhoneState,
  savePendingPhoneState,
} from '../../src/web/lib/http';

afterEach(() => {
  cleanup();
  clearCheckoutHold();
  clearInviteToken();
  clearPendingPhoneState();
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  vi.unstubAllGlobals();
});

function renderShell(initialPath = '/') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="*" element={<div>محتوى الصفحة</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DV-40 Shell, Wake-Up Resilience & Invite Persistence', () => {
  it('turns non-JSON 502/503/504 responses into retryable wake-up ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>502 Bad Gateway</html>', { status: 502 })),
    );
    await expect(apiFetch('/api/auth/me')).rejects.toMatchObject({
      name: 'ApiError',
      status: 502,
      isWakeUp: true,
      message: WAKE_UP_MESSAGE_AR,
    });
  });

  it('shows wake-up status strip instead of guest sign-in when /api/auth/me returns 502', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).startsWith('/api/auth/me')) {
          return new Response('<html>503</html>', { status: 503 });
        }
        return Response.json({});
      }),
    );
    renderShell('/');
    expect(await screen.findByText('الخادم يستيقظ الآن… نعيد المحاولة تلقائياً.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'سجّل الدخول للمتابعة' })).not.toBeInTheDocument();
  });

  it('persists #invite= token in localStorage and sends X-Invitation header', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState({}, '', '/auth#invite=tok_beta_999');

    await apiFetch('/api/auth/me');
    expect(readInviteToken()).toBe('tok_beta_999');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('X-Invitation')).toBe('tok_beta_999');
  });

  it('persists and expires pending WhatsApp verification state', () => {
    const now = Date.parse('2026-12-22T12:00:00.000Z');
    savePendingPhoneState({
      phone: '+970599123456',
      reference: 'otp_ref_123',
      staffWhatsapp: '970599111222',
      expiresAt: '2026-12-22T12:10:00.000Z',
    });
    expect(readPendingPhoneState(now)?.reference).toBe('otp_ref_123');
    expect(readPendingPhoneState(now + 11 * 60_000)).toBeNull();
  });

  it('renders all 5 dock tabs including حسابي for staff and shows live checkout countdown pill', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/auth/me')) {
          return Response.json({
            user: {
              id: 'usr_admin',
              aliasName: 'إدارة',
              area: 'جنين',
              role: 'admin',
              phoneMasked: '+9705***001',
              phoneVerified: true,
              isAdultConfirmed: true,
              isApprovedMerchant: false,
              merchantApplicationStatus: 'none',
              shopName: null,
              isFlagged: false,
            },
          });
        }
        if (url.startsWith('/api/nav-counts')) {
          return Response.json({
            unreadNotifications: 2,
            cartItems: 1,
            unreadMessages: 3,
            admin: {
              pendingListings: 1,
              pendingMerchants: 0,
              pendingReports: 0,
              pendingPayments: 0,
              openDisputes: 0,
              pendingPhoneRequests: 0,
              ordersAtHub: 0,
              totalActionable: 1,
            },
          });
        }
        return Response.json({});
      }),
    );

    renderShell('/auth');
    expect(await screen.findByRole('navigation', { name: 'التنقل السفلي' })).toBeInTheDocument();
    const dock = screen.getByRole('navigation', { name: 'التنقل السفلي' });
    expect(dock.querySelectorAll('a')).toHaveLength(5);
    expect(dock).toHaveTextContent('حسابي');

    act(() => {
      registerCheckoutHold({
        checkoutSessionId: 'chk_live_1',
        expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      });
    });
    expect(await screen.findByText('حجز السلة')).toBeInTheDocument();
    expect(ApiError).toBeDefined();
  });
});
