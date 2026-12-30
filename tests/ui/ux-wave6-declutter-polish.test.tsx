// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AccountHub } from '../../src/web/components/auth/AccountHub';
import { BrandHero } from '../../src/web/components/auth/onboarding/hero-glyphs';
import { QueueSummary } from '../../src/web/components/admin/QueueSummary';
import { Layout } from '../../src/web/components/Layout';
import { PushToggleRow } from '../../src/web/components/notifications/PushToggleRow';
import { PaymentReview } from '../../src/web/components/PaymentReview';
import { Select } from '../../src/web/components/ui';
import { AppHeader } from '../../src/web/components/ui/shell/AppHeader';
import { ACCOUNT_ROUTES } from '../../src/web/lib/navigation';
import { ListingDetailPage } from '../../src/web/pages/ListingDetailPage';
import { NotificationsPage } from '../../src/web/pages/NotificationsPage';
import { TermsPage } from '../../src/web/pages/TermsPage';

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

it('Select renders a themed listbox popover with keyboard selection and preserves fireEvent.change', () => {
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
  expect(options).toHaveLength(3);
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  expect(seen.at(-1)).toBe('price_asc');
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(trigger).toHaveTextContent('السعر: من الأقل');

  // Compatibility with existing fireEvent.change tests
  fireEvent.change(trigger, { target: { value: 'price_desc' } });
  expect(seen.at(-1)).toBe('price_desc');
  expect(trigger).toHaveTextContent('السعر: من الأعلى');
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
