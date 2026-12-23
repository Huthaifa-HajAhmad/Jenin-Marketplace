// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractWhatsappFields } from '../../src/web/components/admin/whatsapp-paste';
import { clearPendingPhoneState, savePendingPhoneState } from '../../src/web/lib/http';
import { AuthPage } from '../../src/web/pages/AuthPage';
import { DisputesPage } from '../../src/web/pages/DisputesPage';

afterEach(() => {
  cleanup();
  clearPendingPhoneState();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

function renderWithClient(ui: React.ReactElement, initialEntries = ['/']) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DV-45 UI Review Regressions', () => {
  it('ignores non-Palestinian timestamps when pasting a WhatsApp message', () => {
    expect(extractWhatsappFields('[12:34:56, 22/12/2026] otp_AbC-123')).toEqual({
      reference: 'otp_AbC-123',
      senderPhone: null,
    });
    expect(extractWhatsappFields('From 0599123456 ref otp_XYZ_1')).toEqual({
      reference: 'otp_XYZ_1',
      senderPhone: '0599123456',
    });
  });

  it('does not show a red error banner on automatic focus recheck 409 waiting state', async () => {
    savePendingPhoneState({
      phone: '+970599111222',
      reference: 'otp_wait_1',
      staffWhatsapp: '970599000111',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: null }), { status: 200 });
      }
      if (url === '/api/auth/verify-otp') {
        return new Response(JSON.stringify({ error: 'بانتظار تأكيد الموظف لرقم الهاتف.' }), { status: 409 });
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithClient(<AuthPage />, ['/auth']);
    await screen.findByRole('link', { name: 'افتح واتساب' });

    fireEvent.focus(window);
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([u]) => String(u) === '/api/auth/verify-otp')).toHaveLength(1);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows logout errors directly to regular users outside the collapsed deletion section', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') {
          return new Response(
            JSON.stringify({
              user: {
                id: 'usr_1',
                aliasName: 'سارة',
                area: 'جنين',
                role: 'user',
                phoneMasked: '+9705***222',
                phoneVerified: true,
                isAdultConfirmed: true,
                isApprovedMerchant: false,
                merchantApplicationStatus: 'none',
                shopName: null,
                isFlagged: false,
              },
            }),
            { status: 200 },
          );
        }
        if (url === '/api/auth/logout') {
          return new Response(JSON.stringify({ error: 'فشل تسجيل الخروج مؤقتاً.' }), { status: 500 });
        }
        return new Response(JSON.stringify({ cart: 0, notifications: 0, messages: 0, admin: 0 }), { status: 200 });
      }),
    );

    renderWithClient(<AuthPage />, ['/auth']);
    const btn = await screen.findByRole('button', { name: 'تسجيل الخروج' });
    fireEvent.click(btn);
    expect(await screen.findByRole('alert')).toHaveTextContent('فشل تسجيل الخروج مؤقتاً.');
  });

  it('shows query errors on DisputesPage instead of hanging or showing empty states', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') {
          return new Response(
            JSON.stringify({
              user: {
                id: 'usr_2',
                aliasName: 'أحمد',
                area: 'جنين',
                role: 'user',
                phoneMasked: '+9705***333',
                phoneVerified: true,
                isAdultConfirmed: true,
                isApprovedMerchant: false,
                merchantApplicationStatus: 'none',
                shopName: null,
                isFlagged: false,
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ error: 'تعذر تحميل النزاعات.' }), { status: 500 });
      }),
    );

    renderWithClient(<DisputesPage />, ['/disputes']);
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((el) => el.textContent?.includes('تعذر تحميل النزاعات.'))).toBe(true);
  });
});
