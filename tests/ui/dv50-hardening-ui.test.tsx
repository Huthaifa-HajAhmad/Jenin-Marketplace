// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountHub } from '../../src/web/components/auth/AccountHub';
import { WhatsappConfirm } from '../../src/web/components/auth/onboarding/ConfirmStep';
import { useSignIn, type SignInState } from '../../src/web/components/auth/use-sign-in';
import { useEndSession } from '../../src/web/components/auth/use-end-session';
import { computeFulfillmentSupport } from '../../src/web/components/cart/fulfillment-support';
import { useOrderIdParam } from '../../src/web/components/disputes/use-order-id-param';
import { NotificationPrefsCard } from '../../src/web/components/notifications/NotificationPrefsCard';
import type { AuthUser } from '../../src/web/lib/api';
import type { AccessibleDisputeOrderDto, DisputeCaseDto } from '../../src/web/lib/disputes-api';

const makeClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

const USER: AuthUser = {
  id: 'usr_1',
  aliasName: 'أم محمد',
  area: 'جنين',
  role: 'user',
  phoneMasked: '+9705***123',
  phoneVerified: true,
  isAdultConfirmed: true,
  isApprovedMerchant: false,
  merchantApplicationStatus: 'none',
  shopName: null,
  isFlagged: false,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('DV-50..DV-53 UI & edge-case regressions', () => {
  it('lets signed-in users edit alias and town inline inside AccountHub via PATCH /api/auth/profile', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/nav-counts')) {
        return new Response(JSON.stringify({ unreadNotifications: 0, cartItems: 0, unreadMessages: 0, admin: null }));
      }
      if (url === '/api/auth/profile' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { aliasName: string; area: string };
        return new Response(JSON.stringify({ user: { ...USER, ...body } }));
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter>
          <AccountHub user={USER} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'تعديل البيانات' }));
    const aliasInput = screen.getByLabelText('اسم المستخدم');
    expect(aliasInput).toHaveFocus();
    fireEvent.change(aliasInput, { target: { value: 'أم خالد' } });
    fireEvent.click(screen.getByRole('radio', { name: 'قباطية' }));
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التعديلات' }));

    await waitFor(() => expect(screen.getByText('تم تحديث بيانات حسابك.')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: 'تعديل البيانات' })).toHaveFocus());
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/profile',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ aliasName: 'أم خالد', area: 'قباطية' }) }),
    );
  });

  it('reveals BootstrapPanel on combined #invite=...&setup=1 hash', () => {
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
        <MemoryRouter initialEntries={['/auth#invite=abc123&setup=1']}>
          <WhatsappConfirm s={signInStub} otp={{ reference: 'otp_123', staffWhatsapp: '970599111222', bootstrapAvailable: true }} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByLabelText(/رمز التهيئة/)).toBeInTheDocument();
  });

  it('ignores stale verify-otp errors after changeNumber()', async () => {
    let rejectVerify!: (err: Error) => void;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/request-otp') {
        return new Response(
          JSON.stringify({ phoneE164: '+970599111222', expiresAt: new Date(Date.now() + 600_000).toISOString(), devCode: '123456' }),
        );
      }
      return await new Promise<Response>((_, reject) => {
        rejectVerify = reject;
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useSignIn(), {
      wrapper: ({ children }) => <QueryClientProvider client={makeClient()}>{children}</QueryClientProvider>,
    });

    act(() => result.current.setPhone('0599111222'));
    await act(async () => {
      await result.current.request.mutateAsync();
    });
    act(() => result.current.submitCode('123456'));
    await waitFor(() => expect(rejectVerify).toBeDefined());
    act(() => result.current.changeNumber());
    await act(async () => {
      rejectVerify(new Error('رمز قديم'));
    });
    expect(result.current.visibleVerifyError).toBeUndefined();
  });

  it('does not override a manual staff click inside useOrderIdParam', () => {
    const selectOrder = vi.fn();
    const selectDispute = vi.fn();
    const setViewTab = vi.fn();
    renderHook(() =>
      useOrderIdParam({
        orderIdParam: 'ord_1',
        orders: [{ id: 'ord_1', canOpenDispute: false, activeDisputeId: 'dsp_1' } as AccessibleDisputeOrderDto],
        mine: [],
        staff: [{ id: 'dsp_1', orderId: 'ord_1' } as DisputeCaseDto],
        isStaff: true,
        hasManualSelection: true,
        selectOrder,
        selectDispute,
        setViewTab,
      }),
    );
    expect(selectOrder).not.toHaveBeenCalled();
    expect(selectDispute).not.toHaveBeenCalled();
    expect(setViewTab).not.toHaveBeenCalled();
  });

  it('restricts courier methods while keeping shop pickup open for Q29 reliability accounts', () => {
    const support = computeFulfillmentSupport(
      [['shop_pickup', 'courier_delivery']],
      { codRestricted: true, requiresDeliveryPrepayment: true, shopPickupOnly: true },
    );
    expect(support.shop_pickup.supported).toBe(true);
    expect(support.hub_delivery.supported).toBe(false);
    expect(support.direct_courier.supported).toBe(false);
    expect(support.hub_delivery.reason).toContain('الاستلام المجاني من المحل');
  });

  it('shows Web Push toggle when push-config is enabled and handles shared-device/key-rotation states', async () => {
    const oldKey = new Uint8Array(65).fill(1).buffer;
    const unsubscribe = vi.fn(async () => true);
    const existingSub = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/old',
      options: { applicationServerKey: oldKey },
      unsubscribe,
      toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/old', keys: { p256dh: 'p', auth: 'a' } }),
    };
    const subscribe = vi.fn(async () => ({
      endpoint: 'https://fcm.googleapis.com/fcm/send/new',
      options: { applicationServerKey: new Uint8Array(65).fill(2).buffer },
      unsubscribe: vi.fn(async () => true),
      toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/new', keys: { p256dh: 'p2', auth: 'a2' } }),
    }));
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        ready: Promise.resolve({ pushManager: { getSubscription: async () => existingSub, subscribe } }),
        getRegistration: async () => ({ pushManager: { getSubscription: async () => existingSub } }),
      },
      configurable: true,
    });
    Object.defineProperty(window, 'PushManager', { value: class {}, configurable: true });
    Object.defineProperty(window, 'Notification', { value: { permission: 'granted', requestPermission: async () => 'granted' }, configurable: true });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/notifications/push-config')) {
        return new Response(JSON.stringify({ enabled: true, publicKey: 'B'.repeat(87), subscribedCount: 0, isCurrentDeviceSubscribed: false }));
      }
      if (url === '/api/notifications/preferences') {
        return new Response(
          JSON.stringify({
            preferences: {
              ordersEnabled: true, messagesEnabled: true, payoutsEnabled: true,
              disputesEnabled: true, discoveryEnabled: true, donationsEnabled: true,
              quietHoursEnabled: false, quietStartMinutes: 1320, quietEndMinutes: 420,
              lockScreenPrivateMode: true, digestMode: 'instant',
            },
          }),
        );
      }
      return new Response('{}');
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <QueryClientProvider client={makeClient()}>
        <NotificationPrefsCard userId="usr_1" />
      </QueryClientProvider>,
    );

    const toggle = await screen.findByRole('switch', { name: 'إشعارات الجهاز الفورية' });
    // Shared device: browser has sub, server says NOT owned by this user -> must render OFF.
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    // Enabling with rotated VAPID key unsubscribes old subscription before subscribing again.
    fireEvent.click(toggle);
    await waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(subscribe).toHaveBeenCalledTimes(1));

    // Logout unsubscribes browser push and notifies server.
    const endHook = renderHook(() => useEndSession(), {
      wrapper: ({ children }) => <QueryClientProvider client={makeClient()}>{children}</QueryClientProvider>,
    });
    await act(async () => {
      await endHook.result.current.mutateAsync(false);
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/notifications/push-subscriptions',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('gives clear removal guidance when a restricted buyer has delivery-only items in cart', () => {
    const support = computeFulfillmentSupport(
      [['courier_delivery']],
      { codRestricted: true, requiresDeliveryPrepayment: true, shopPickupOnly: true },
    );
    expect(support.shop_pickup.supported).toBe(false);
    expect(support.hub_delivery.supported).toBe(false);
    expect(support.hub_delivery.reason).toContain('أزل القطع');
  });
});
