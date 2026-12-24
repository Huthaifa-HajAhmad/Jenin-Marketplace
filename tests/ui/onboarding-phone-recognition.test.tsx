// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WhatsappConfirm } from '../../src/web/components/auth/onboarding/ConfirmStep';
import { SignInFlow } from '../../src/web/components/auth/SignInFlow';
import { useSignIn, type SignInState } from '../../src/web/components/auth/use-sign-in';
import { markStorySeen } from '../../src/web/components/auth/story/story-seen';
import { clearPendingPhoneState, savePendingPhoneState } from '../../src/web/lib/http';

const makeClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

// These tests are about signing in; the opening story has its own file.
beforeEach(markStorySeen);

afterEach(() => {
  cleanup();
  clearPendingPhoneState();
  window.localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Onboarding phone recognition and Step 2 wait UX', () => {
  it('validates PhoneStep against parsePalestinePhone including 9-digit local, 051, and copy-paste marks', () => {
    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter initialEntries={['/auth']}>
          <SignInFlow />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const input = screen.getByLabelText('رقم هاتفك');
    const submit = screen.getByRole('button', { name: 'متابعة' });

    for (const valid of ['599123456', '0511234567', '\u061C+970\u201159\u2011123\u20114567']) {
      fireEvent.change(input, { target: { value: valid } });
      expect(submit, valid).toBeEnabled();
    }

    fireEvent.change(input, { target: { value: '059123456' } });
    expect(submit).toBeDisabled();
    expect(screen.getByText(/أدخل رقماً فلسطينياً صالحاً/)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: '+14155551234' } });
    expect(submit).toBeDisabled();
    expect(screen.getByText(/\+970591234567/)).toBeInTheDocument();
  });

  it('shows quiet admin setup link on /auth and reveals BootstrapPanel when clicked', () => {
    const signInStub = {
      phone: '+970599000001',
      changeNumber: vi.fn(),
      autoPollStopped: false,
      visibleVerifyError: undefined,
      retryCheck: vi.fn(),
      verify: { isPending: false },
    } as unknown as SignInState;

    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter initialEntries={['/auth']}>
          <WhatsappConfirm
            s={signInStub}
            otp={{ reference: 'otp_wait_setup', staffWhatsapp: '970599111222', bootstrapAvailable: true }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.queryByText(/رمز التهيئة/)).not.toBeInTheDocument();
    expect(screen.getByText('أرسل الرسالة في واتساب ثم ارجع هنا؛ يتم الدخول تلقائياً فور تأكيد الإدارة.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'دخول المشرف' }));
    expect(screen.getByText('تأكيد دخول المشرف الأول (رمز التهيئة)')).toBeInTheDocument();
  });

  it('shows auto-verify guidance when whatsappAutoVerify is enabled', () => {
    const signInStub = {
      phone: '+970599000001',
      changeNumber: vi.fn(),
      autoPollStopped: false,
      visibleVerifyError: undefined,
      retryCheck: vi.fn(),
      verify: { isPending: false },
    } as unknown as SignInState;

    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter initialEntries={['/auth']}>
          <WhatsappConfirm
            s={signInStub}
            otp={{ reference: 'otp_auto', staffWhatsapp: '970599111222', whatsappAutoVerify: true }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('أرسل الرسالة الجاهزة في واتساب ثم ارجع هنا للدخول تلقائياً.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'دخول المشرف' })).not.toBeInTheDocument();
  });

  it('stops polling and shows the expiry message once expiresAt passes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    savePendingPhoneState({
      phone: '0598051380',
      reference: 'otp_exp_1',
      staffWhatsapp: '970599111222',
      expiresAt: new Date(Date.now() + 10_000).toISOString(),
    });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'بانتظار تأكيد الموظف لرقم الهاتف.' }), { status: 409 }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useSignIn(), {
      wrapper: ({ children }) => <QueryClientProvider client={makeClient()}>{children}</QueryClientProvider>,
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_500);
    });
    expect(result.current.autoPollStopped).toBe(true);
    expect(result.current.isExpired).toBe(true);
    expect(result.current.visibleVerifyError).toContain('انتهت مهلة تأكيد الرقم');
    const callsAtExpiry = fetchMock.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetchMock.mock.calls.length).toBe(callsAtExpiry);
  });
});
