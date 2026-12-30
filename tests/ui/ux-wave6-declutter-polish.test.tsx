// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Direction } from 'radix-ui';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AccountHub } from '../../src/web/components/auth/AccountHub';
import { GoogleAccess } from '../../src/web/components/auth/GoogleAccess';
import { BrandHero } from '../../src/web/components/auth/onboarding/hero-glyphs';
import { QueueSummary } from '../../src/web/components/admin/QueueSummary';
import { OrdersCard } from '../../src/web/components/cart/OrdersCard';
import { Layout } from '../../src/web/components/Layout';
import { CatalogFilterSheet } from '../../src/web/components/listings/CatalogFilterSheet';
import { PushToggleRow } from '../../src/web/components/notifications/PushToggleRow';
import { PaymentReview } from '../../src/web/components/PaymentReview';
import { Select } from '../../src/web/components/ui';
import { AppHeader } from '../../src/web/components/ui/shell/AppHeader';
import { ACCOUNT_ROUTES } from '../../src/web/lib/navigation';
import { queryKeys } from '../../src/web/lib/query-keys';
import { AuthPage } from '../../src/web/pages/AuthPage';
import { ListingDetailPage } from '../../src/web/pages/ListingDetailPage';
import { NotificationsPage } from '../../src/web/pages/NotificationsPage';
import { CreateListingPage } from '../../src/web/pages/CreateListingPage';
import { TermsPage } from '../../src/web/pages/TermsPage';
import { pickSelectOption } from './select-helper';

const ADMIN = {
  id: 'usr_adm', aliasName: 'تجربة 1', area: 'جنين', role: 'admin' as const,
  phoneMasked: '+9725***380', phoneVerified: true, isAdultConfirmed: true,
  isApprovedMerchant: false, merchantApplicationStatus: 'none' as const, shopName: null, isFlagged: false,
  googleLinked: false, hasPassword: true,
};

const USER = { ...ADMIN, id: 'usr_u1', role: 'user' as const, hasPassword: undefined };

const wrap = (ui: React.ReactNode, path = '/') => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
  </QueryClientProvider>
);

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

it('AppHeader does not put unprefixed inline-flex alongside hidden on the tablet account pill', () => {
  render(wrap(<AppHeader user={USER} isUnavailable={false} counts={undefined} isStaff={false} />));
  const accountLinks = screen.getAllByRole('link').filter((a) => a.getAttribute('href') === '/auth');
  const tabletPill = accountLinks.find((a) => a.textContent?.includes('تجربة 1'));
  expect(tabletPill).toBeTruthy();
  const classes = tabletPill!.className.split(/\s+/);
  expect(classes).toContain('hidden');
  expect(classes).toContain('sm:inline-flex');
  expect(classes).not.toContain('inline-flex');
});

it('Select renders a themed listbox popover with keyboard selection and suppresses no-op changes', () => {
  const seen: string[] = [];
  function Demo() {
    const [val, setVal] = useState('newest');
    return (
      <label>
        الترتيب
        <Select value={val} onChange={(e) => { seen.push(e.target.value); setVal(e.target.value); }}>
          <option value="newest">الأحدث أولاً</option>
          <option value="price_asc">السعر: من الأقل</option>
          <option value="price_desc">السعر: من الأعلى</option>
          <option value="disabled_opt" disabled>معطّل</option>
        </Select>
      </label>
    );
  }
  render(<Demo />);
  const trigger = screen.getByRole('combobox', { name: 'الترتيب' });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  const listId = trigger.getAttribute('aria-controls')!;
  expect(document.getElementById(listId)).toHaveAttribute('role', 'listbox');

  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const options = screen.getAllByRole('option');
  expect(options).toHaveLength(4);
  // Reselecting already-selected option does not emit onChange
  fireEvent.click(options[0]!);
  expect(seen).toHaveLength(0);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');

  // Keyboard skips disabled option on End
  fireEvent.click(trigger);
  fireEvent.keyDown(trigger, { key: 'End' });
  expect(trigger.getAttribute('aria-activedescendant')).toMatch(/-opt-2$/);
  fireEvent.keyDown(trigger, { key: 'ArrowUp' });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  expect(seen).toEqual(['price_asc']);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(trigger).toHaveTextContent('السعر: من الأقل');

  // Clicking disabled option is ignored
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('option', { name: 'معطّل' }));
  expect(seen).toEqual(['price_asc']);
});

it('Select supports native required validation, omits disabled values from FormData, and handles nested Escape inside Sheet', async () => {
  const { container } = render(
    <form>
      <Select aria-label="السبب" name="reason" required defaultValue="">
        <option value="">اختر</option>
        <option value="damage">تلف</option>
      </Select>
      <Select aria-label="مقفول" name="locked" disabled value="fixed">
        <option value="fixed">ثابت</option>
      </Select>
    </form>,
  );
  const form = container.querySelector('form')!;
  expect(form.checkValidity()).toBe(false);
  expect(new FormData(form).get('locked')).toBeNull();
  pickSelectOption(screen.getByRole('combobox', { name: 'السبب' }), 'damage');
  expect(form.checkValidity()).toBe(true);
  expect(new FormData(form).get('reason')).toBe('damage');
  cleanup();

  render(wrap(
    <Direction.Provider dir="rtl">
      <CatalogFilterSheet
        filters={{ q: '', category: 'all', sellerChannel: 'all', sellerId: '', condition: 'all', area: '', minPrice: '', maxPrice: '', minDiscountPct: 0, inspectedOnly: false, negotiableOnly: false, sort: 'newest' }}
        onChange={vi.fn()}
        preferred=""
        onPreferredChange={vi.fn()}
        priceRangeInvalid={false}
        total={1}
        onReset={vi.fn()}
      />
    </Direction.Provider>,
  ));
  fireEvent.click(screen.getByRole('button', { name: 'تصفية' }));
  const dialog = await screen.findByRole('dialog', { name: 'تصفية' });
  const sortTrigger = within(dialog).getByRole('combobox', { name: 'الترتيب' });
  fireEvent.click(sortTrigger);
  const listbox = await screen.findByRole('listbox');
  expect(dialog.contains(listbox)).toBe(false);
  // First Escape closes only the Select listbox; second closes the Sheet
  fireEvent.keyDown(document.body, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  expect(screen.getByRole('dialog', { name: 'تصفية' })).toBeVisible();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'تصفية' })).toBeNull());
});

it('PushToggleRow calls requestPermission synchronously on click and explains denied permission clearly', async () => {
  const requestPermission = vi.fn(() => Promise.resolve<'denied'>('denied'));
  vi.stubGlobal('Notification', Object.assign(function Notification() {}, { permission: 'denied', requestPermission }));
  vi.stubGlobal('PushManager', function PushManager() {});
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager: { getSubscription: async () => null } }) },
  });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ enabled: true, publicKey: 'BEl6', isCurrentDeviceSubscribed: false })));

  render(wrap(<PushToggleRow userId="usr_u1" />));
  expect(await screen.findByText(/أيقونة القفل|إعدادات الموقع/)).toBeVisible();

  // When permission is default, requestPermission is invoked inside the click handler
  Object.defineProperty(Notification, 'permission', { configurable: true, value: 'default' });
  cleanup();
  render(wrap(<PushToggleRow userId="usr_u1" />));
  const sw = await screen.findByRole('switch', { name: 'إشعارات الجهاز الفورية' });
  fireEvent.click(sw);
  expect(requestPermission).toHaveBeenCalledTimes(1);
});

it('declutters navigation, AccountHub, /notifications, /items/:id, /admin, /terms, and hero copy', async () => {
  expect(ACCOUNT_ROUTES).not.toContain('/messages');
  expect(ACCOUNT_ROUTES).toContain('/my-listings');

  // Hero & Terms copy
  render(wrap(<BrandHero />));
  expect(screen.getByText('من الناس لكل الناس، اعرض ما تملك بسهولة!')).toBeVisible();
  cleanup();

  render(wrap(<TermsPage />));
  expect(screen.getByText(/الطلب يكون معه التزام بالاستلام، والدفع يكون عند الاستلام/)).toBeVisible();
  cleanup();

  // QueueSummary hides zero-count chips; PaymentReview has no inner duplicate تحديث button
  render(<QueueSummary chips={[{ id: 'a', label: 'الطلبات', count: 0 }, { id: 'b', label: 'الإعلانات', count: 2 }]} />);
  expect(screen.queryByRole('link', { name: /الطلبات/ })).toBeNull();
  expect(screen.getByRole('link', { name: /الإعلانات/ })).toBeVisible();
  cleanup();

  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [] })));
  render(wrap(<PaymentReview userId="usr_adm" canDecide={false} />));
  await screen.findByText('لا توجد دفعات معلّقة.');
  expect(screen.queryByRole('button', { name: 'تحديث' })).toBeNull();
  cleanup();

  // AccountRail desktop-only + mobile back link on subpages; AccountHub grouped & no dock duplicates on mobile
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: ADMIN, googleClientId: 'cid.apps.googleusercontent.com' });
    if (url.startsWith('/api/nav-counts')) return Response.json({ unreadNotifications: 2, cartItems: 0, unreadMessages: 1, buyerActionable: 0, admin: 1 });
    return Response.json({ items: [] });
  }));
  render(wrap(
    <Routes>
      <Route element={<Layout />}>
        <Route path="/auth" element={<AccountHub user={ADMIN} />} />
        <Route path="/notifications" element={<NotificationsPage />} />
      </Route>
    </Routes>,
    '/auth',
  ));
  const cardNav = await screen.findByRole('navigation', { name: 'خدمات حسابي' });
  expect(within(cardNav).queryByRole('link', { name: 'طلباتي' })).toBeNull();
  expect(within(cardNav).queryByRole('link', { name: /أضف قطعة/ })).toBeNull();
  expect(within(cardNav).queryByRole('link', { name: /الرسائل/ })).toBeNull();
  expect(screen.getByText('الأمان وإعدادات الحساب')).toBeVisible();
  cleanup();

  // /notifications: single h1 (صندوق الإشعارات), prefs collapsed, >6 capped
  const manyNotifs = Array.from({ length: 8 }, (_, i) => ({
    id: `n_${i}`, category: 'orders', eventType: 'order_placed', titleAr: `إشعار رقم ${i + 1}`,
    bodyAr: 'تفاصيل', actionPath: '/orders', readAt: null, deliveredAt: new Date().toISOString(), createdAt: new Date().toISOString(),
  }));
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: USER });
    if (url.startsWith('/api/notifications/preferences')) return Response.json({ preferences: {} });
    if (url.startsWith('/api/notifications')) return Response.json({ items: manyNotifs, unreadCount: 8, deferredCount: 0 });
    return Response.json({});
  }));
  render(wrap(
    <Routes>
      <Route element={<Layout />}>
        <Route path="/notifications" element={<NotificationsPage />} />
      </Route>
    </Routes>,
    '/notifications',
  ));
  expect(await screen.findByRole('heading', { level: 1, name: /صندوق الإشعارات/ })).toBeVisible();
  expect(await screen.findByRole('button', { name: 'عرض إشعارات أقدم' })).toBeVisible();
  expect(screen.queryByText('إشعار رقم 7')).toBeNull();
  expect(screen.queryByRole('switch', { name: 'الطلبات والتجهيز والتسليم' })).not.toBeVisible();
  cleanup();

  // /items/:id without measurements hides #measurements link, titles section الحالة والعيوب, and puts description before secondary actions
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: USER });
    if (url.startsWith('/api/listings/lst_no_cm')) {
      return Response.json({
        listing: {
          id: 'lst_no_cm', titleAr: 'قميص كتان', descriptionAr: 'وصف القميص الواضح للمشتري',
          category: 'tops', sellerChannel: 'personal', listingType: 'sale', serviceMode: 'self',
          priceAgorot: 5000, regularPriceAgorot: null, discountPct: null, area: 'جنين',
          colorAr: 'بيج', sizeLabel: 'M', sizeType: 'letter', condition: 'good',
          noKnownDefects: true, defects: [], defectDetails: null, measurements: {},
          fulfillmentOptions: ['shop_pickup'], isNegotiable: true, isInspected: false,
          hasCatalogPhoto: false, photos: [], seller: { id: 'sel_2', displayName: 'سارة', isVerifiedMerchant: false, completedSalesCount: 1, activeListingsCount: 1 },
          variants: [{ id: 'v1', sizeLabel: 'M', colorAr: 'بيج', availableStock: 1, isInspectionReserved: false, isInspected: false }],
        },
      });
    }
    return Response.json({ items: [], groups: [] });
  }));
  render(wrap(
    <Routes><Route path="/items/:id" element={<ListingDetailPage />} /></Routes>,
    '/items/lst_no_cm',
  ));
  const desc = await screen.findByText('وصف القميص الواضح للمشتري');
  const offerBtn = screen.getByRole('button', { name: 'اقترح سعراً' });
  expect(desc.compareDocumentPosition(offerBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'القياسات والحالة' })).toBeNull();
  expect(screen.getByRole('heading', { name: 'الحالة والعيوب' })).toBeVisible();
});

it('requires explicit unchecked confirmation of pending Google account on admin PasswordStep', async () => {
  const sent: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) {
      return Response.json({
        user: null,
        googleClientId: 'cid.apps.googleusercontent.com',
        pendingGoogle: { label: 'other@gmail.com', mode: 'link', expiresAt: '2099-01-01T00:00:00.000Z', confirmationId: 'cid_123' },
      });
    }
    if (url === '/api/auth/request-otp') return Response.json({ phoneE164: '+970599000001', passwordRequired: true });
    if (url === '/api/auth/password-sign-in') {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ error: 'كلمة السر غير صحيحة.' }, { status: 403 });
    }
    return Response.json({});
  }));
  render(wrap(<AuthPage />, '/auth'));
  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0599000001' } });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));
  const pw = await screen.findByLabelText('كلمة السر');
  expect(screen.getByText('other@gmail.com')).toBeVisible();
  const checkbox = screen.getByRole('checkbox', { name: /ربط حساب Google/ });
  expect(checkbox).not.toBeChecked();

  fireEvent.change(pw, { target: { value: 'زيتون-جنين-2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'دخول' }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).not.toHaveProperty('linkPendingGoogleConfirmation');

  fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole('button', { name: 'دخول' }));
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1]).toMatchObject({ linkPendingGoogleConfirmation: 'cid_123' });
});

it('supports first-password setup for Google-only admins and completes ChoosePasswordStep on Google link', async () => {
  const pwBodies: Array<Record<string, unknown>> = [];
  let adminUser = { ...ADMIN, googleLinked: true, hasPassword: false, needsPassword: false };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: adminUser, googleClientId: 'cid.apps.googleusercontent.com' });
    if (url === '/api/auth/password') {
      pwBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      adminUser = { ...adminUser, hasPassword: true };
      return Response.json({ ok: true });
    }
    return Response.json({ items: [] });
  }));
  render(wrap(<AuthPage />, '/auth'));
  fireEvent.click(await screen.findByText('الأمان وإعدادات الحساب'));
  expect(screen.getByText(/عيّن كلمة سر/)).toBeVisible();
  expect(screen.queryByText(/تأكيد رقم الهاتف أعلاه/)).toBeNull();
  fireEvent.click(screen.getByText('تعيين كلمة سر احتياطية'));
  expect(screen.queryByLabelText('كلمة السر الحالية')).toBeNull();
  fireEvent.change(screen.getByLabelText('كلمة السر الجديدة'), { target: { value: 'زيتون-جنين-2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'حفظ كلمة السر' }));
  await waitFor(() => expect(pwBodies).toHaveLength(1));
  expect(pwBodies[0]).toEqual({ password: 'زيتون-جنين-2026' });
  expect(await screen.findByRole('button', { name: 'فك الربط' })).toBeVisible();
  cleanup();

  // Linking Google during mandatory ChoosePasswordStep clears needsPassword immediately
  let setupUser = { ...ADMIN, googleLinked: false, hasPassword: false, needsPassword: true };
  const initialize = vi.fn();
  const renderButton = vi.fn();
  vi.stubGlobal('google', { accounts: { id: { initialize, renderButton } } });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: setupUser, googleClientId: 'cid.apps.googleusercontent.com' });
    if (url === '/api/auth/google/link') {
      setupUser = { ...setupUser, googleLinked: true, needsPassword: false };
      return Response.json({ linked: true });
    }
    return Response.json({});
  }));
  render(wrap(<AuthPage />, '/auth'));
  await screen.findByLabelText('كلمة السر الجديدة');
  await waitFor(() => expect(document.querySelector('script[src*="accounts.google.com"]')).toBeTruthy());
  document.querySelectorAll('script[src*="accounts.google.com"]').forEach((s) => fireEvent.load(s));
  await waitFor(() => expect(renderButton).toHaveBeenCalled());
  initialize.mock.calls[0]![0].callback({ credential: 'tok' });
  expect(await screen.findByRole('heading', { name: 'حسابك موثّق وجاهز' })).toBeVisible();
});

it('preserves measurements when reselecting the current category on /sell', async () => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: USER });
    return Response.json({ items: [] });
  }));
  render(wrap(<CreateListingPage />, '/sell'));
  const chest = await screen.findByLabelText('عرض الصدر (مفرود)');
  fireEvent.change(chest, { target: { value: '52' } });
  const category = screen.getByLabelText('التصنيف');
  const currentVal = category.getAttribute('data-value')!;
  pickSelectOption(category, currentVal);
  expect(chest).toHaveValue('52');
  fireEvent.click(category);
  fireEvent.keyDown(category, { key: 'Enter' });
  expect(chest).toHaveValue('52');
  const other = currentVal === 'jackets' ? 'dresses' : 'jackets';
  pickSelectOption(category, other);
  expect(screen.queryByDisplayValue('52')).toBeNull();
});

it('caps OrdersCard groups at 6 while keeping highlighted notification order visible', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ group: null, defaultParcelDeliveryFeeAgorot: 2000 })));
  const orders = Array.from({ length: 8 }, (_, i) => ({
    id: `ord_${i + 1}`,
    checkoutGroupId: `grp_${i + 1}`,
    sellerId: 'sel_1',
    sellerChannel: 'personal' as const,
    serviceMode: 'self' as const,
    fulfillmentMethod: 'shop_pickup' as const,
    status: 'confirmed_preparing' as const,
    subtotalAgorot: 5000,
    sellerProceedsAgorot: 4750,
    confirmByAt: new Date().toISOString(),
    readyByAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    items: [{ id: `oi_${i + 1}`, titleArSnapshot: `قطعة طلب ${i + 1}`, sizeLabel: 'M', colorAr: 'أسود', quantity: 1, unitPriceAgorot: 5000, lineTotalAgorot: 5000 }],
  }));
  render(wrap(
    <OrdersCard
      orders={orders}
      userId={USER.id}
      defaultParcelFeeAgorot={2000}
      highlightOrderId="ord_8"
      onChoiceSaved={vi.fn()}
      onCancelled={vi.fn()}
    />,
  ));
  expect(screen.getByText('قطعة طلب 1')).toBeVisible();
  expect(screen.getByText('قطعة طلب 8')).toBeVisible();
  expect(screen.queryByText('قطعة طلب 7')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'عرض المزيد' }));
  expect(screen.getByText('قطعة طلب 7')).toBeVisible();
});

it('checks server push config for desktop-mode iPadOS, keeps Google skeleton until iframe load, and isolates bidi text', async () => {
  // Desktop-mode iPadOS without PushManager
  vi.stubGlobal('PushManager', undefined);
  Object.defineProperty(navigator, 'platform', { configurable: true, value: 'MacIntel' });
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ enabled: false, publicKey: null, isCurrentDeviceSubscribed: false })));
  const { container: offContainer } = render(wrap(<PushToggleRow userId={USER.id} />));
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(offContainer.textContent).toBe('');
  cleanup();

  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ enabled: true, publicKey: 'BEl6', isCurrentDeviceSubscribed: false })));
  render(wrap(<PushToggleRow userId={USER.id} />));
  expect(await screen.findByText(/إضافة إلى الشاشة الرئيسية/)).toBeVisible();
  Object.defineProperty(navigator, 'platform', { configurable: true, value: 'Win32' });
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 0 });
  cleanup();

  // Slow Google iframe stays behind skeleton past 500ms until load fires
  vi.useFakeTimers();
  try {
    let injectedFrame: HTMLIFrameElement | null = null;
    vi.stubGlobal('google', {
      accounts: {
        id: {
          initialize: vi.fn(),
          renderButton: (el: HTMLElement) => {
            injectedFrame = document.createElement('iframe');
            el.appendChild(injectedFrame);
          },
        },
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ user: null, googleClientId: 'cid.apps.googleusercontent.com' })));
    const { container } = render(wrap(<GoogleAccess variant="primary" />));
    await vi.waitFor(() => expect(document.querySelector('script[src*="accounts.google.com"]')).toBeTruthy());
    document.querySelectorAll('script[src*="accounts.google.com"]').forEach((s) => fireEvent.load(s));
    await vi.waitFor(() => expect(injectedFrame).toBeTruthy());
    vi.advanceTimersByTime(500);
    expect(container.querySelector('.opacity-0')).toBeTruthy();
    fireEvent.load(injectedFrame!);
    expect(container.querySelector('.opacity-0')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(container.querySelector('.opacity-100')).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
  cleanup();

  // Bidi isolation on AccountHub alias/area and tabular-nums on TermsPage countdown
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ user: ADMIN, googleClientId: 'cid.apps.googleusercontent.com' })));
  render(wrap(<AccountHub user={{ ...ADMIN, aliasName: 'Test اسم', area: 'Area جنين' }} />));
  expect(screen.getByText('Test اسم').tagName.toLowerCase()).toBe('bdi');
  expect(screen.getByText('Area جنين').tagName.toLowerCase()).toBe('bdi');
  cleanup();

  render(wrap(<TermsPage />));
  expect(screen.getByText('10')).toHaveClass('tabular-nums');
});

it('requires unchecked pending Google confirmation on CodeConfirm and ProfileStep', async () => {
  const verifyBodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) {
      return Response.json({
        user: null,
        googleClientId: 'cid.apps.googleusercontent.com',
        pendingGoogle: { label: 'staff-other@gmail.com', mode: 'link', expiresAt: '2099-01-01T00:00:00.000Z', confirmationId: 'cid_otp_1' },
      });
    }
    if (url === '/api/auth/request-otp') return Response.json({ phoneE164: '+970599222111', expiresAt: '2099-01-01T00:00:00.000Z', devCode: '123456' });
    if (url === '/api/auth/verify-otp') {
      verifyBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ error: 'رمز خاطئ.' }, { status: 400 });
    }
    return Response.json({});
  }));
  render(wrap(<AuthPage />, '/auth'));
  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0599222111' } });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));
  const code = await screen.findByLabelText('رمز التحقق');
  expect(screen.getByText('staff-other@gmail.com')).toBeVisible();
  const checkbox = screen.getByRole('checkbox', { name: /ربط حساب Google/ });
  expect(checkbox).not.toBeChecked();

  fireEvent.change(code, { target: { value: '123456' } });
  await waitFor(() => expect(verifyBodies).toHaveLength(1));
  expect(verifyBodies[0]).not.toHaveProperty('linkPendingGoogle');
  expect(verifyBodies[0]).not.toHaveProperty('linkPendingGoogleConfirmation');

  fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole('button', { name: 'دخول' }));
  await waitFor(() => expect(verifyBodies).toHaveLength(2));
  expect(verifyBodies[1]).toMatchObject({ linkPendingGoogleConfirmation: 'cid_otp_1' });
  cleanup();

  // ProfileStep
  const profileBodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) {
      return Response.json({
        user: { ...ADMIN, isAdultConfirmed: false },
        googleClientId: 'cid.apps.googleusercontent.com',
        pendingGoogle: { label: 'staff-other@gmail.com', mode: 'link', expiresAt: '2099-01-01T00:00:00.000Z', confirmationId: 'cid_prof_1' },
      });
    }
    if (url === '/api/auth/profile') {
      profileBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ error: 'تعذّر الحفظ.' }, { status: 400 });
    }
    return Response.json({});
  }));
  render(wrap(<AuthPage />, '/auth'));
  fireEvent.change(await screen.findByLabelText('الاسم الظاهر للمشترين'), { target: { value: 'ليلى' } });
  fireEvent.click(screen.getByRole('radio', { name: 'جنين' }));
  fireEvent.click(screen.getByLabelText('عمري 18 عاماً أو أكثر'));
  const profCheckbox = screen.getByRole('checkbox', { name: /ربط حساب Google/ });
  expect(profCheckbox).not.toBeChecked();

  fireEvent.click(screen.getByRole('button', { name: 'ابدأ التسوق' }));
  await waitFor(() => expect(profileBodies).toHaveLength(1));
  expect(profileBodies[0]).not.toHaveProperty('linkPendingGoogle');
  expect(profileBodies[0]).not.toHaveProperty('linkPendingGoogleConfirmation');

  fireEvent.click(profCheckbox);
  fireEvent.click(screen.getByRole('button', { name: 'ابدأ التسوق' }));
  await waitFor(() => expect(profileBodies).toHaveLength(2));
  expect(profileBodies[1]).toMatchObject({ linkPendingGoogleConfirmation: 'cid_prof_1' });
});

it('Select does not steal focus back after Tab or outside click, but restores focus on selection and Escape', async () => {
  render(
    <div>
      <button type="button">قبل</button>
      <Select aria-label="الترتيب" defaultValue="newest">
        <option value="newest">الأحدث</option>
        <option value="price_asc">الأقل</option>
      </Select>
      <input aria-label="بعد" type="text" />
    </div>,
  );
  const trigger = screen.getByRole('combobox', { name: 'الترتيب' });
  const afterInput = screen.getByLabelText('بعد');

  // Tab closes listbox without pulling focus back when moving to adjacent control
  trigger.focus();
  fireEvent.click(trigger);
  expect(screen.getByRole('listbox')).toBeVisible();
  fireEvent.keyDown(trigger, { key: 'Tab' });
  afterInput.focus();
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  expect(afterInput).toHaveFocus();

  // Outside click leaves focus on the clicked control
  fireEvent.click(trigger);
  expect(await screen.findByRole('listbox')).toBeVisible();
  fireEvent.pointerDown(afterInput);
  afterInput.focus();
  fireEvent.mouseDown(afterInput);
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  expect(afterInput).toHaveFocus();

  // Selecting an option restores focus to trigger
  fireEvent.click(trigger);
  pickSelectOption(trigger, 'price_asc');
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  expect(trigger).toHaveFocus();

  // Escape restores focus to trigger
  fireEvent.click(trigger);
  expect(await screen.findByRole('listbox')).toBeVisible();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  expect(trigger).toHaveFocus();
});

it('resets pending Google link consent when changing phone number or starting a new verification attempt', async () => {
  const verifyBodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) {
      return Response.json({
        user: null,
        googleClientId: 'cid.apps.googleusercontent.com',
        pendingGoogle: {
          label: 'staff-other@gmail.com',
          mode: 'link',
          expiresAt: '2099-01-01T00:00:00.000Z',
          confirmationId: 'cid_reset_1',
        },
      });
    }
    if (url === '/api/auth/request-otp') {
      const body = JSON.parse(String(init?.body)) as { phone?: string };
      return Response.json({
        phoneE164: body.phone === '0599333444' ? '+970599333444' : '+970599222111',
        expiresAt: '2099-01-01T00:00:00.000Z',
        devCode: '123456',
      });
    }
    if (url === '/api/auth/verify-otp') {
      verifyBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ error: 'رمز خاطئ.' }, { status: 400 });
    }
    return Response.json({});
  }));

  render(wrap(<AuthPage />, '/auth'));
  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0599222111' } });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));

  const firstCheckbox = await screen.findByRole('checkbox', { name: /ربط حساب Google/ });
  expect(firstCheckbox).not.toBeChecked();
  fireEvent.click(firstCheckbox);
  expect(firstCheckbox).toBeChecked();

  // Switch to a different phone number
  fireEvent.click(screen.getByRole('button', { name: 'تغيير' }));
  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0599333444' } });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));

  const secondCode = await screen.findByLabelText('رمز التحقق');
  const secondCheckbox = screen.getByRole('checkbox', { name: /ربط حساب Google/ });
  expect(secondCheckbox).not.toBeChecked();

  fireEvent.change(secondCode, { target: { value: '123456' } });
  await waitFor(() => expect(verifyBodies).toHaveLength(1));
  expect(verifyBodies[0]?.phone).toBe('0599333444');
  expect(verifyBodies[0]).not.toHaveProperty('linkPendingGoogle');
  expect(verifyBodies[0]).not.toHaveProperty('linkPendingGoogleConfirmation');

  // Re-consent on second attempt, then click تغيير and re-submit the exact same phone
  fireEvent.click(secondCheckbox);
  expect(secondCheckbox).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'تغيير' }));
  fireEvent.click(await screen.findByRole('button', { name: 'متابعة' }));

  const thirdCode = await screen.findByLabelText('رمز التحقق');
  const thirdCheckbox = screen.getByRole('checkbox', { name: /ربط حساب Google/ });
  expect(thirdCheckbox).not.toBeChecked();

  fireEvent.change(thirdCode, { target: { value: '123456' } });
  await waitFor(() => expect(verifyBodies).toHaveLength(2));
  expect(verifyBodies[1]?.phone).toBe('0599333444');
  expect(verifyBodies[1]).not.toHaveProperty('linkPendingGoogle');
  expect(verifyBodies[1]).not.toHaveProperty('linkPendingGoogleConfirmation');
});

it('clears PasswordStep Google-link consent on cancel even if the same pending Google account returns after refresh', async () => {
  const sent: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) {
      return Response.json({
        user: null,
        googleClientId: 'cid.apps.googleusercontent.com',
        pendingGoogle: {
          label: 'other@gmail.com',
          mode: 'link',
          expiresAt: '2099-01-01T00:00:00.000Z',
          confirmationId: 'cid_123',
        },
      });
    }
    if (url === '/api/auth/request-otp') return Response.json({ phoneE164: '+970599000001', passwordRequired: true });
    if (url === '/api/auth/google/cancel') return Response.json({ error: 'تعذّر الإلغاء.' }, { status: 500 });
    if (url === '/api/auth/password-sign-in') {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ error: 'كلمة السر غير صحيحة.' }, { status: 403 });
    }
    return Response.json({});
  }));

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/auth']}>
        <AuthPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0599000001' } });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));
  const pw = await screen.findByLabelText('كلمة السر');
  const checkbox = screen.getByRole('checkbox', { name: /ربط حساب Google/ });
  fireEvent.click(checkbox);
  expect(checkbox).toBeChecked();

  fireEvent.click(screen.getByRole('button', { name: 'إلغاء' }));
  await waitFor(() => expect(screen.queryByText('other@gmail.com')).toBeNull());

  await qc.invalidateQueries({ queryKey: queryKeys.me() });
  expect(await screen.findByText('other@gmail.com')).toBeVisible();
  const returnedCheckbox = screen.getByRole('checkbox', { name: /ربط حساب Google/ });
  expect(returnedCheckbox).not.toBeChecked();

  fireEvent.change(pw, { target: { value: 'زيتون-جنين-2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'دخول' }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).not.toHaveProperty('linkPendingGoogleConfirmation');
});
