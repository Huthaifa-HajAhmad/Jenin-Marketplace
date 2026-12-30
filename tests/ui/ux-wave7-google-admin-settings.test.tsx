// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminDashboard } from '../../src/web/components/admin/AdminDashboard';
import { AccountHub } from '../../src/web/components/auth/AccountHub';
import { GoogleAccess } from '../../src/web/components/auth/GoogleAccess';
import { GoogleProfileStep } from '../../src/web/components/auth/onboarding/GoogleProfileStep';
import { MarketIntro } from '../../src/web/components/auth/onboarding/MarketIntro';
import { CheckoutHoldCard } from '../../src/web/components/cart/CheckoutHoldCard';
import { SellerInspectionsSection } from '../../src/web/components/listings/mine/SellerInspectionsSection';
import { SellerOrdersSection } from '../../src/web/components/listings/mine/SellerOrdersSection';
import { AppHeader } from '../../src/web/components/ui/shell/AppHeader';
import { ListingDetailPage } from '../../src/web/pages/ListingDetailPage';
import { MyListingsPage } from '../../src/web/pages/MyListingsPage';
import { saveGoogleAuthHint } from '../../src/web/lib/http';

const ADMIN = {
  id: 'usr_adm', aliasName: 'إدارة', area: 'جنين', role: 'admin' as const,
  phoneMasked: '+9705***380', phoneVerified: true, isAdultConfirmed: true,
  isApprovedMerchant: false, merchantApplicationStatus: 'none' as const, shopName: null, isFlagged: false,
  googleLinked: true, hasPassword: true,
};

const GOOGLE_USER = {
  id: 'usr_g1', aliasName: 'ليان', area: 'جنين', role: 'user' as const,
  phoneMasked: 'غير مؤكد', phoneVerified: false, googleLinked: true, accountVerified: true,
  isAdultConfirmed: true, isApprovedMerchant: false, merchantApplicationStatus: 'none' as const,
  shopName: null, isFlagged: false,
};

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

it('completes GoogleProfileStep without a phone input', async () => {
  const sent: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/auth/google/complete') {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ user: GOOGLE_USER });
    }
    return Response.json({});
  }));

  render(wrap(
    <GoogleProfileStep
      pendingGoogle={{ label: 'lian@gmail.com', suggestedName: 'ليان', mode: 'signup', expiresAt: '2099-01-01T00:00:00.000Z' }}
      onCancel={vi.fn()}
      closable={false}
    />,
    '/auth',
  ));

  expect(screen.queryByLabelText(/رقم الهاتف/)).toBeNull();
  fireEvent.click(screen.getByLabelText('جنين'));
  fireEvent.click(screen.getByLabelText('عمري 18 عاماً أو أكثر'));
  fireEvent.click(screen.getByRole('button', { name: 'ابدأ التسوق' }));

  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toEqual({ aliasName: 'ليان', area: 'جنين', isAdultConfirmed: true });
});

it('hides unverified phone placeholder and folds VerifyAccountPhone inside security settings on AccountHub', () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ user: GOOGLE_USER, googleClientId: 'cid.apps.googleusercontent.com' })));
  render(wrap(<AccountHub user={GOOGLE_USER} />));

  expect(screen.queryByText(/غير مؤكد/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'تأكيد رقم الهاتف' })).not.toBeVisible();

  fireEvent.click(screen.getByText('الأمان وإعدادات الحساب'));
  expect(screen.getByRole('button', { name: 'تأكيد رقم الهاتف' })).toBeVisible();
});

it('requires delivery phone on CheckoutHoldCard only when buyer has no account phone', async () => {
  const onSubmitted = vi.fn();
  const submitBodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/submit')) {
      submitBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ orders: [] }, { status: 201 });
    }
    return Response.json({});
  }));

  render(wrap(
    <CheckoutHoldCard
      sessionId="chk_1"
      expiresAt="2099-01-01T00:00:00.000Z"
      nowMs={Date.parse('2026-12-30T18:00:00.000Z')}
      paymentNote="cash_only"
      focusSubmit={false}
      fulfillmentMethod="hub_delivery"
      defaultTown="جنين"
      requirePhone
      onSubmitted={onSubmitted}
    />,
  ));

  const phoneField = screen.getByLabelText(/رقم الهاتف للتوصيل/);
  fireEvent.change(screen.getByLabelText(/الشارع وأقرب معلم/), { target: { value: 'قرب الدوار الرئيسي' } });
  fireEvent.click(screen.getByRole('button', { name: 'تأكيد وإرسال الطلبات' }));
  expect(await screen.findByText(/اكتب رقماً فلسطينياً صالحاً/)).toBeVisible();
  expect(submitBodies).toHaveLength(0);

  fireEvent.change(phoneField, { target: { value: '0599123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'تأكيد وإرسال الطلبات' }));
  await waitFor(() => expect(submitBodies).toHaveLength(1));
  cleanup();

  render(wrap(
    <CheckoutHoldCard
      sessionId="chk_2"
      expiresAt="2099-01-01T00:00:00.000Z"
      nowMs={Date.parse('2026-12-30T18:00:00.000Z')}
      paymentNote="cash_only"
      focusSubmit={false}
      fulfillmentMethod="hub_delivery"
      defaultTown="جنين"
      requirePhone={false}
      onSubmitted={onSubmitted}
    />,
  ));
  expect(screen.getByLabelText(/رقم آخر للاتصال/)).toBeVisible();
  fireEvent.change(screen.getByLabelText(/الشارع وأقرب معلم/), { target: { value: 'قرب الدوار الرئيسي' } });
  fireEvent.click(screen.getByRole('button', { name: 'تأكيد وإرسال الطلبات' }));
  await waitFor(() => expect(submitBodies).toHaveLength(2));
});

it('excludes collected/declined inspections from admin badges, collapses empty donation deliveries, and exposes runtime inviteOnly switch', async () => {
  const modeBodies: Array<Record<string, unknown>> = [];
  let inviteOnly = false;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/admin/invitations/mode') && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as { inviteOnly: boolean };
      modeBodies.push(body);
      inviteOnly = body.inviteOnly;
      return Response.json({ inviteOnly });
    }
    if (url.startsWith('/api/admin/inspections')) {
      return Response.json({
        items: [{
          id: 'insp_4274a1c1',
          listingId: 'lst_1',
          variantId: 'var_1',
          listingTitle: 'مخدة كنب',
          sizeLabel: '40x20',
          colorAr: 'بيج',
          status: 'declined',
          feeAgorot: 500,
          finding: 'match',
          feePayer: 'requester',
          feeCollectionStatus: 'collected_cash',
          feeReceiptRef: 'cash:#4274a1c1',
          fulfillmentExpiresAt: null,
          decisionExpiresAt: null,
          createdAt: '2026-12-30T18:00:00.000Z',
        }],
      });
    }
    if (url.startsWith('/api/admin/settlements')) return Response.json({ settlements: [], eligibleSellers: [] });
    if (url.startsWith('/api/admin/admins')) return Response.json({ items: [] });
    if (url.startsWith('/api/admin/shop')) return Response.json({ shop: null, contact: { phone: null, whatsapp: null } });
    if (url.startsWith('/api/nav-counts')) {
      return Response.json({ unreadNotifications: 0, cartItems: 0, unreadMessages: 0, buyerActionable: 0, admin: null });
    }
    return Response.json({ items: [], total: 0 });
  }));

  render(wrap(<AdminDashboard me={{ user: ADMIN, inviteOnly }} user={ADMIN} />, '/admin'));

  const opsTab = await screen.findByRole('tab', { name: /التشغيل اليومي/ });
  await waitFor(() => expect(screen.getByText(/طلبات الفحص ورسومها/)).toBeVisible());
  expect(opsTab.textContent).not.toContain('1');
  expect(screen.getByText('لا توجد طلبات فحص تنتظر إجراءً.')).toBeVisible();
  expect(screen.getByText(/فحوصات منتهية أو محصّلة/)).toBeVisible();
  expect(screen.queryByText('توصيل التبرعات الخاصة')).toBeNull();
  expect(screen.getByText(/لا يوجد شيء في:/)).toHaveTextContent('توصيل التبرعات');

  fireEvent.click(screen.getByRole('tab', { name: /إعدادات المحل والفريق/ }));
  expect(await screen.findByRole('heading', { name: 'التسجيل والدعوات' })).toBeVisible();
  const toggle = screen.getByRole('switch', { name: /قصر التسجيل الجديد على روابط الدعوة/ });
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  fireEvent.click(toggle);
  await waitFor(() => expect(modeBodies).toEqual([{ inviteOnly: true }]));
});

it('renders MarketIntro Google chrome immediately, stabilizes GoogleAccess iframe reveal at width 280, and merges AppHeader classes cleanly', async () => {
  saveGoogleAuthHint(true);
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
  render(wrap(<MarketIntro onPhone={vi.fn()} onStory={vi.fn()} />, '/auth'));
  expect(screen.getByText('الدخول بحساب Google')).toBeVisible();
  cleanup();

  vi.useFakeTimers();
  try {
    let injectedFrame: HTMLIFrameElement | null = null;
    const renderButton = vi.fn((el: HTMLElement, _options?: Record<string, unknown>) => {
      injectedFrame = document.createElement('iframe');
      el.appendChild(injectedFrame);
    });
    vi.stubGlobal('google', {
      accounts: { id: { initialize: vi.fn(), renderButton } },
    });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ user: null, googleClientId: 'cid.apps.googleusercontent.com' })));
    const { container } = render(wrap(<GoogleAccess variant="primary" />));
    await vi.waitFor(() => expect(document.querySelector('script[src*="accounts.google.com"]')).toBeTruthy());
    document.querySelectorAll('script[src*="accounts.google.com"]').forEach((s) => fireEvent.load(s));
    await vi.waitFor(() => expect(renderButton).toHaveBeenCalled());
    expect(renderButton.mock.calls[0]?.[1]).toMatchObject({ width: 280 });
    expect(injectedFrame).toBeTruthy();

    fireEvent.load(injectedFrame!);
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    // Personalized resize/attribute mutation resets the quiet window
    await act(async () => {
      injectedFrame!.setAttribute('style', 'width: 280px; height: 44px;');
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(180);
    });
    expect(container.querySelector('.opacity-0')).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(container.querySelector('.opacity-100')).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
  cleanup();

  render(wrap(<AppHeader user={GOOGLE_USER} isUnavailable={false} counts={undefined} isStaff={false} />));
  const favLink = screen.getAllByRole('link').find((a) => a.getAttribute('href') === '/favorites');
  expect(favLink).toBeTruthy();
  const classes = favLink!.className.split(/\s+/);
  expect(classes).toContain('hidden');
  expect(classes).toContain('sm:flex');
  expect(classes).not.toContain('flex');
});

it('shows a Back button on ListingDetailPage returning to history or /', async () => {
  const listingPayload = {
    listing: {
      id: 'lst_1', sellerChannel: 'personal', listingType: 'sale', serviceMode: 'self',
      category: 'jackets', titleAr: 'طقم مع تنورة', descriptionAr: 'طقم أنيق بحالة ممتازة',
      brand: null, colorAr: 'بيج', sizeLabel: '38', sizeType: 'numeric', condition: 'like_new',
      isSealed: false, noKnownDefects: true, defects: [], defectDetails: null, measurements: {},
      priceAgorot: 15000, regularPriceAgorot: null, discountPct: null, isNegotiable: false,
      fulfillmentOptions: ['shop_pickup'], area: 'جنين', isInspected: false, hasCatalogPhoto: false,
      expiresAt: '2027-02-01T00:00:00.000Z', createdAt: '2026-12-30T18:00:00.000Z',
      photos: [], variants: [{ id: 'v1', sizeLabel: '38', colorAr: 'بيج', physicalStock: 1, availableStock: 1, variantPriceAgorot: null, isInspected: false }],
      seller: { id: 'usr_s1', displayName: 'سارة', shopName: null, area: 'جنين', isVerifiedMerchant: false, completedSalesCount: 2, activeListingsCount: 1 },
    },
  };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
    if (url.startsWith('/api/listings/lst_1')) return Response.json(listingPayload);
    return Response.json({ items: [] });
  }));

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/favorites', '/items/lst_1']} initialIndex={1}>
        <Routes>
          <Route path="/" element={<p>صفحة التصفح</p>} />
          <Route path="/favorites" element={<p>صفحة المفضلة</p>} />
          <Route path="/items/:id" element={<ListingDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'رجوع' }));
  expect(await screen.findByText('صفحة المفضلة')).toBeVisible();
  cleanup();

  // Direct link with no history falls back to /
  window.history.replaceState({}, '', '/items/lst_1');
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/items/lst_1']}>
        <Routes>
          <Route path="/" element={<p>صفحة التصفح</p>} />
          <Route path="/items/:id" element={<ListingDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'رجوع' }));
  expect(await screen.findByText('صفحة التصفح')).toBeVisible();
});

it('shows seller drop-off next-step guidance without shop details and folds finished seller orders and inspections', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/shop')) {
      return Response.json({ shop: null, contact: { phone: null, whatsapp: '+970599111222' } });
    }
    return Response.json({ items: [] });
  }));

  const orders = [
    {
      id: 'ord_8cb5b3ba', checkoutGroupId: 'grp_1', sellerId: 'usr_s1', sellerChannel: 'personal' as const,
      serviceMode: 'self' as const, fulfillmentMethod: 'hub_delivery' as const, status: 'confirmed_preparing' as const,
      subtotalAgorot: 15000, sellerProceedsAgorot: 14250, confirmByAt: '2026-12-31T18:00:00.000Z',
      readyByAt: '2027-01-02T19:30:00.000Z', createdAt: '2026-12-30T18:00:00.000Z',
      items: [{ id: 'oi1', titleArSnapshot: 'طقم مع تنورة', sizeLabel: '38', colorAr: 'بيج', quantity: 1, unitPriceAgorot: 15000, lineTotalAgorot: 15000 }],
    },
    {
      id: 'ord_f15227c3', checkoutGroupId: 'grp_2', sellerId: 'usr_s1', sellerChannel: 'personal' as const,
      serviceMode: 'self' as const, fulfillmentMethod: 'shop_pickup' as const, status: 'cancelled' as const,
      subtotalAgorot: 2500, sellerProceedsAgorot: 2375, confirmByAt: '2026-12-31T18:00:00.000Z',
      readyByAt: '2027-01-02T19:30:00.000Z', createdAt: '2026-12-30T17:00:00.000Z',
      items: [{ id: 'oi2', titleArSnapshot: 'صواني تقديم', sizeLabel: '40', colorAr: 'خشبي', quantity: 1, unitPriceAgorot: 2500, lineTotalAgorot: 2500 }],
    },
  ];
  const inspections = [
    {
      id: 'insp_active', listingId: 'l1', variantId: 'v1', listingTitle: 'معطف صوف', sizeLabel: 'M', colorAr: 'أسود',
      status: 'confirmed_reserved', feeAgorot: 500, finding: null, feePayer: null, feeCollectionStatus: 'pending' as const,
      feeReceiptRef: null, fulfillmentExpiresAt: null, decisionExpiresAt: null, reportNotes: null, createdAt: '2026-12-30T18:00:00.000Z',
    },
    {
      id: 'insp_old', listingId: 'l2', variantId: 'v2', listingTitle: 'مخدة كنب', sizeLabel: '40x20', colorAr: 'بيج',
      status: 'declined', feeAgorot: 500, finding: 'match' as const, feePayer: 'requester' as const, feeCollectionStatus: 'collected_cash' as const,
      feeReceiptRef: null, fulfillmentExpiresAt: null, decisionExpiresAt: null, reportNotes: null, createdAt: '2026-12-30T17:00:00.000Z',
    },
  ];

  render(wrap(
    <>
      <SellerOrdersSection orders={orders} />
      <SellerInspectionsSection inspections={inspections} />
    </>,
  ));

  expect(screen.getByRole('heading', { name: /طلبات الشراء الواردة \(\s*1\s*\)/ })).toBeVisible();
  expect(await screen.findByText(/الخطوة التالية: سلّم القطعة في محل السوق بجنين/)).toBeVisible();
  expect(await screen.findByRole('link', { name: /التواصل مع المحل عبر واتساب/ })).toBeVisible();
  expect(screen.getByText((_c, el) => el?.tagName === 'SUMMARY' && /طلبات سابقة أو ملغاة/.test(el.textContent ?? '') && /1/.test(el.textContent ?? ''))).toBeVisible();
  expect(screen.getByText(/صواني تقديم/)).not.toBeVisible();

  expect(screen.getByText(/سلّم القطعة في محل السوق لإتمام الفحص/)).toBeVisible();
  expect(screen.getByText((_c, el) => el?.tagName === 'SUMMARY' && /فحوصات سابقة/.test(el.textContent ?? '') && /1/.test(el.textContent ?? ''))).toBeVisible();
  expect(screen.getByText(/مخدة كنب/)).not.toBeVisible();
});

it('puts incoming seller orders before listings and renders idle MerchantApplicationCard as a quiet sunken footer on MyListingsPage', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: GOOGLE_USER });
    if (url.startsWith('/api/shop')) return Response.json({ shop: null, contact: { phone: null, whatsapp: '+970599111222' } });
    if (url.startsWith('/api/orders/seller')) {
      return Response.json({
        items: [{
          id: 'ord_8cb5b3ba', checkoutGroupId: 'grp_1', sellerId: GOOGLE_USER.id, sellerChannel: 'personal',
          serviceMode: 'self', fulfillmentMethod: 'hub_delivery', status: 'confirmed_preparing',
          subtotalAgorot: 15000, sellerProceedsAgorot: 14250, confirmByAt: '2026-12-31T18:00:00.000Z',
          readyByAt: '2027-01-02T19:30:00.000Z', createdAt: '2026-12-30T18:00:00.000Z',
          items: [{ id: 'oi1', titleArSnapshot: 'طقم مع تنورة', sizeLabel: '38', colorAr: 'بيج', quantity: 1, unitPriceAgorot: 15000, lineTotalAgorot: 15000 }],
        }],
      });
    }
    if (url.startsWith('/api/seller/listings')) {
      return Response.json({
        items: [{
          id: 'lst_1', listingType: 'sale', sellerChannel: 'personal', serviceMode: 'self',
          titleAr: 'قميص كتان', category: 'tops', area: 'جنين', sizeLabel: 'M', colorAr: 'أبيض',
          priceAgorot: 6000, expectedProceedsAgorot: 5700, moderationStatus: 'active', isInspected: false,
          variants: [{ id: 'v1', sizeLabel: 'M', colorAr: 'أبيض', physicalStock: 1, availableStock: 1 }],
        }],
      });
    }
    return Response.json({ items: [] });
  }));

  render(wrap(<MyListingsPage />, '/my-listings'));
  const ordersHeading = await screen.findByRole('heading', { name: /طلبات الشراء الواردة/ });
  const merchantHeading = await screen.findByRole('heading', { name: 'هل تملك محلاً تجارياً؟' });
  const merchantToggle = screen.getByRole('button', { name: 'تقديم طلب توثيق محل' });
  expect(merchantToggle).toHaveAttribute('aria-expanded', 'false');
  expect(ordersHeading.compareDocumentPosition(merchantHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  const listingTitle = await screen.findByText('قميص كتان');
  expect(ordersHeading.compareDocumentPosition(listingTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(listingTitle.compareDocumentPosition(merchantHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  const merchantSection = merchantHeading.closest('section');
  expect(merchantSection).toHaveClass('bg-sunken');
  expect(merchantSection).not.toHaveClass('bg-surface');
});

it('shows DeliveryFeeCard in admin team tab and updates delivery fee in shekels', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/admin/settings/delivery-fee' && init?.method === 'PUT') {
      return Response.json({ parcelDeliveryFeeAgorot: 1500 });
    }
    if (url.startsWith('/api/admin/system-status')) {
      return Response.json({
        uptimeSeconds: 120, version: '1.0.0', nodeVersion: 'v22', dataDirBytes: 1000,
        diskFreeBytes: 5000, diskTotalBytes: 10000, dbSizeBytes: 500, uploadsBytes: 500,
        whatsappAutoVerifyConfigured: false, pushConfigured: false, maintenanceTokenConfigured: false,
        lastBackupAt: null,
        operationalConfig: {
          parcelDeliveryFeeAgorot: 2000, bankTransferFeeAgorot: 0, inspectionDecisionHours: 24,
          inspectionCompletionHours: 72, acceptedOfferCheckoutHours: 12, returnWindowHours: 24, merchantReturnWindowHours: 48,
        },
      });
    }
    if (url.startsWith('/api/shop')) return Response.json({ shop: null, contact: { phone: null, whatsapp: null } });
    if (url.startsWith('/api/admin/settlements')) return Response.json({ settlements: [] });
    return Response.json({ items: [] });
  });
  vi.stubGlobal('fetch', fetchMock);

  render(wrap(
    <AdminDashboard
      me={{
        user: { ...GOOGLE_USER, role: 'admin', phoneVerified: true, phoneMasked: '+97059***001' },
        inviteOnly: true,
      } as never}
      user={{ ...GOOGLE_USER, role: 'admin', phoneVerified: true, phoneMasked: '+97059***001' }}
    />,
    '/admin?tab=team',
  ));

  const feeInput = await screen.findByLabelText(/أجرة التوصيل لكل طرد/);
  expect(feeInput).toHaveValue('20');
  fireEvent.change(feeInput, { target: { value: '15' } });
  fireEvent.click(screen.getByRole('button', { name: 'حفظ أجرة التوصيل' }));
  expect(await screen.findByText('تم تحديث أجرة التوصيل.')).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/admin/settings/delivery-fee',
    expect.objectContaining({ method: 'PUT', body: JSON.stringify({ parcelDeliveryFeeAgorot: 1500 }) }),
  );
});
