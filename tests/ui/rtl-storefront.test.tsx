// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';
import { clearCheckoutHold } from '../../src/web/lib/checkout-hold';
import { formatPalestineDateTime } from '../../src/web/lib/formatters';

function renderWithRoute(route: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Arabic RTL Storefront UI', () => {
  afterEach(() => {
    cleanup();
    clearCheckoutHold();
    window.sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it('renders guest browse cards with only the shop discount on the photo', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) {
        return new Response(JSON.stringify({ user: null }), { status: 200 });
      }
      if (url.startsWith('/api/listings')) {
        return new Response(
          JSON.stringify({
            total: 1,
            items: [
              {
                id: 'lst_1',
                sellerChannel: 'merchant',
                listingType: 'sale',
                serviceMode: 'self',
                category: 'dresses',
                titleAr: 'فستان سهرة مطرز',
                descriptionAr: 'وصف',
                brand: null,
                colorAr: 'أخضر',
                sizeLabel: 'M',
                sizeType: 'letter',
                condition: 'new_with_tags',
                isSealed: false,
                noKnownDefects: true,
                defects: [],
                defectDetails: null,
                measurements: { chestWidthCm: 46, waistCm: 38, lengthCm: 140 },
                priceAgorot: 17000,
                regularPriceAgorot: 20000,
                discountPct: 15,
                isNegotiable: false,
                fulfillmentOptions: ['shop_pickup'],
                area: 'جنين',
                moderationStatus: 'active',
                isInspected: true,
                hasCatalogPhoto: false,
                expiresAt: '2027-01-17T00:00:00.000Z',
                createdAt: '2026-12-17T00:00:00.000Z',
                photos: [],
                seller: {
                  id: 'usr_m1',
                  displayName: 'بوتيك الياسمين',
                  area: 'جنين',
                  sellerChannel: 'merchant',
                  isVerifiedMerchant: true,
                  completedSalesCount: 5,
                  activeListingsCount: 2,
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithRoute('/');

    expect(await screen.findByText('فستان سهرة مطرز')).toBeInTheDocument();
    // Trust badges live on the product page; the card keeps one label: the shop discount.
    expect(screen.queryByText('بائع موثّق')).not.toBeInTheDocument();
    expect(screen.queryByText('منتج مفحوص')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /عرض محل، خصم 15%/ })).toHaveAttribute('href', '/items/lst_1');
    expect(screen.getByText('₪170')).toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'تبرعات خاصة' })).toHaveAttribute('href', '/donations');
    expect(screen.queryByRole('link', { name: 'تقارير التشغيل' })).not.toBeInTheDocument();
    const searchInput = screen.getByPlaceholderText(/ابحث بالعربي/);
    fireEvent.change(searchInput, { target: { value: 'بنطال' } });
    fireEvent.submit(screen.getByRole('search'));

    await waitFor(() => {
      const calls = fetchMock.mock.calls.map(([u]) => String(u));
      expect(calls.some((u) => u.includes('/api/listings?q='))).toBe(true);
    });
  });

  it.each([
    ['/donations', 'سجّل الدخول للمتابعة'],
    ['/notifications', 'سجّل الدخول للمتابعة'],
    ['/reports', 'تسجيل الدخول بحساب الإدارة'],
  ])('directs guests at %s to authentication', async (route, label) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ user: null })));
    renderWithRoute(route);
    expect(await screen.findByRole('link', { name: label }, { timeout: 5000 })).toHaveAttribute('href', '/auth?return');
  });

  it('shows live merchant discount validation and ₪161.50 proceeds preview on CreateListingPage', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'usr_m1',
                aliasName: 'أبو كريم',
                area: 'جنين',
                role: 'user',
                phoneMasked: '+9705***222',
                phoneVerified: true,
                isAdultConfirmed: true,
                isApprovedMerchant: true,
                merchantApplicationStatus: 'approved',
                shopName: 'بوتيك الياسمين',
                isFlagged: false,
              },
            }),
            { status: 200 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderWithRoute('/sell');

    const merchantChannelBtn = await screen.findByRole('button', {
      name: /مخزون المحل/,
    });
    fireEvent.click(merchantChannelBtn);

    const regularInput = screen.getByPlaceholderText('مثال: 200');
    const offerInput = screen.getByPlaceholderText('مثال: 170');

    fireEvent.change(regularInput, { target: { value: '200' } });
    fireEvent.change(offerInput, { target: { value: '180' } });
    expect(await screen.findByText(/أقل من الحد الأدنى المطلوب لعروض المحلات/)).toBeInTheDocument();

    fireEvent.change(offerInput, { target: { value: '170' } });
    expect(await screen.findByText(/نسبة الخصم مطابقة: 15%/)).toBeInTheDocument();
    expect(screen.getByText('₪161.50')).toBeInTheDocument();
  });

  it.each(['personal', 'merchant'] as const)('shows %s terms on the listing and cart with restricted chat and checkout holds', async (sellerChannel) => {
    const terms = sellerChannel === 'personal' ? /بموافقة البائع/ : /48 ساعة من الاستلام/;
    let heldExpiresAt: string | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'usr_buyer',
                aliasName: 'مشتري',
                area: 'جنين',
                role: 'user',
                phoneMasked: '+9705***111',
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
        if (url.startsWith('/api/listings/lst_1/messages') && init?.method === 'POST') {
          return new Response(
            JSON.stringify({ error: 'يُمنع مشاركة أرقام الهاتف في المحادثة.' }),
            { status: 400 },
          );
        }
        if (url.startsWith('/api/listings/lst_1')) {
          return new Response(
            JSON.stringify({
              listing: {
                id: 'lst_1',
                sellerChannel,
                listingType: 'sale',
                serviceMode: 'self',
                category: 'jackets',
                titleAr: 'جاكيت شتوي للعرض',
                descriptionAr: 'جاكيت مبطن.',
                brand: null,
                colorAr: 'أسود',
                sizeLabel: 'M',
                sizeType: 'letter',
                condition: 'like_new',
                isSealed: false,
                noKnownDefects: true,
                defects: [],
                defectDetails: null,
                measurements: { chestWidthCm: 52, lengthCm: 66 },
                priceAgorot: 9000,
                regularPriceAgorot: null,
                discountPct: null,
                isNegotiable: false,
                fulfillmentOptions: ['shop_pickup'],
                area: 'جنين',
                moderationStatus: 'active',
                isInspected: false,
                hasCatalogPhoto: false,
                expiresAt: '2027-02-17T00:00:00.000Z',
                createdAt: '2026-12-17T00:00:00.000Z',
                photos: [],
                variants: [
                  {
                    id: 'var_m',
                    sizeLabel: 'M',
                    colorAr: 'أسود',
                    physicalStock: 2,
                    activeReservedQty: 0,
                    availableStock: 2,
                    variantPriceAgorot: 9000,
                    isInspectionReserved: false,
                  },
                ],
                seller: {
                  id: 'usr_seller',
                  displayName: 'أم سارة',
                  area: 'جنين',
                  sellerChannel,
                  isVerifiedMerchant: false,
                  completedSalesCount: 1,
                  activeListingsCount: 1,
                },
              },
            }),
            { status: 200 },
          );
        }
        if (url.startsWith('/api/cart')) {
          const groups = [
            {
              sellerId: 'usr_seller',
              sellerDisplayName: 'أم سارة',
              sellerChannel,
              items: [
                {
                  cartItemId: 'crt_1',
                  listingId: 'lst_1',
                  variantId: 'var_m',
                  titleAr: 'جاكيت شتوي للعرض',
                  sizeLabel: 'M',
                  colorAr: 'أسود',
                  quantity: 1,
                  unitPriceAgorot: 9000,
                  availableStock: 2,
                  offerId: null,
                },
              ],
            },
          ];
          return new Response(
            JSON.stringify({
              groups,
              heldSession: heldExpiresAt
                ? { checkoutSessionId: 'chk_1', expiresAt: heldExpiresAt, fulfillmentMethod: 'shop_pickup', groups }
                : null,
            }),
            { status: 200 },
          );
        }
        if (url.startsWith('/api/orders/buyer') || url.startsWith('/api/inspections/mine') || url.startsWith('/api/offers/mine')) {
          return new Response(JSON.stringify({ items: [] }), { status: 200 });
        }
        if (url.startsWith('/api/checkout/start')) {
          heldExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
          return new Response(
            JSON.stringify({
              checkoutSessionId: 'chk_1',
              expiresAt: heldExpiresAt,
              items: [],
            }),
            { status: 201 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderWithRoute('/items/lst_1');
    expect(await screen.findByText(/المتوفر: 2/)).toBeInTheDocument();
    expect(screen.getByText(terms)).toBeInTheDocument();
    expect(screen.getByText(/العيب غير المعلن/)).toBeInTheDocument();
    const chatBox = screen.getByPlaceholderText('اسأل عن القياس أو الحالة...');
    fireEvent.change(chatBox, { target: { value: '0599123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال' }));
    expect(await screen.findByText(/يُمنع مشاركة أرقام الهاتف في المحادثة/)).toBeInTheDocument();

    cleanup();
    renderWithRoute('/cart');
    expect(await screen.findByText(/طلب البائع: أم سارة/)).toBeInTheDocument();
    expect(screen.getByText(terms)).toBeInTheDocument();
    expect(screen.getByText(/العيب غير المعلن/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /حجز القطع لمدة 10 دقائق/ }));
    expect(await screen.findByText(/القطع محجوزة لإتمام الطلب/)).toBeInTheDocument();
  });

  it('renders all 6 required Arabic seller statement blocks on SellerStatementPage', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'usr_seller',
                aliasName: 'أم كريم',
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
        if (url.startsWith('/api/seller/statement')) {
          return new Response(
            JSON.stringify({
              payoutMethod: 'cash_shop',
              bankTransferFeeAgorot: 0,
              summary: {
                cutoffIso: '2026-12-20T12:00:00.000Z',
                grossRecordedAgorot: 120000,
                refundedAgorot: -15000,
                pendingEligibilityAgorot: 20000,
                disputedHeldAgorot: 0,
                eligibleSalesGrossAgorot: 85000,
                commissionNetAgorot: -4250,
                inspectionDeductionsAgorot: -1000,
                inboundDeductionsAgorot: 0,
                alreadyPaidOutAgorot: 0,
                rawEligibleNetAgorot: 79750,
                eligiblePayableAgorot: 79750,
                reconciliationDiffAgorot: 0,
              },
              nextPayout: null,
              payouts: [],
              entries: [],
            }),
            { status: 200 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderWithRoute('/statement');
    expect(await screen.findByText('الرصيد المعلّق')).toBeInTheDocument();
    expect(screen.getByText('المبلغ المستحق')).toBeInTheDocument();
    expect(screen.getByText('الدفعة القادمة')).toBeInTheDocument();
    expect(screen.getByText('إجمالي المبيعات')).toBeInTheDocument();
    expect(screen.getByText('العمولات والرسوم')).toBeInTheDocument();
    expect(screen.getByText(/سجل الدفعات/)).toBeInTheDocument();
    expect(screen.getAllByText('₪797.50').length).toBeGreaterThanOrEqual(1);
  });

  it.each(['guest', 'buyer'])('shows seller reviews and variant-specific price and inspection to a %s', async viewer => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              user: viewer === 'guest' ? null : {
                id: 'usr_buyer',
                aliasName: 'ريم',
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
        if (url.startsWith('/api/sellers/usr_seller/reviews')) {
          return Response.json({
            seller: { id: 'usr_seller', displayName: 'أم سارة', completedSalesCount: 2 },
            summary: { reviewCount: 1, averageOverall: 5 },
            reviews: [{ id: 'review1', reviewerAlias: 'هدى', overallRating: 5, commentAr: 'القياسات مطابقة للوصف' }],
          });
        }
        if (url.startsWith('/api/listings/lst_var')) {
          return new Response(
            JSON.stringify({
              listing: {
                id: 'lst_var',
                sellerChannel: 'personal',
                listingType: 'sale',
                serviceMode: 'self',
                category: 'jackets',
                titleAr: 'معطف متعدد المقاسات',
                descriptionAr: 'معطف شتوي نظيف بمقاسين.',
                brand: null,
                colorAr: 'أزرق',
                sizeLabel: 'M',
                sizeType: 'letter',
                condition: 'like_new',
                isSealed: false,
                noKnownDefects: true,
                defects: [],
                defectDetails: null,
                measurements: { chestWidthCm: 52, lengthCm: 66 },
                priceAgorot: 12000,
                regularPriceAgorot: null,
                discountPct: null,
                isNegotiable: false,
                fulfillmentOptions: ['shop_pickup'],
                area: 'جنين',
                moderationStatus: 'active',
                isInspected: false,
                hasCatalogPhoto: false,
                expiresAt: '2027-02-01T00:00:00.000Z',
                createdAt: '2026-12-17T00:00:00.000Z',
                photos: [],
                variants: [
                  {
                    id: 'var_m',
                    sizeLabel: 'M',
                    colorAr: 'أزرق',
                    physicalStock: 1,
                    variantPriceAgorot: null,
                    isInspected: false,
                    availableStock: 1,
                    activeReservedQty: 0,
                    isInspectionReserved: false,
                  },
                  {
                    id: 'var_l',
                    sizeLabel: 'L',
                    colorAr: 'أسود',
                    physicalStock: 1,
                    variantPriceAgorot: 9500,
                    isInspected: true,
                    availableStock: 1,
                    activeReservedQty: 0,
                    isInspectionReserved: false,
                  },
                ],
                seller: {
                  id: 'usr_seller',
                  displayName: 'أم سارة',
                  area: 'جنين',
                  sellerChannel: 'personal',
                  isVerifiedMerchant: false,
                  completedSalesCount: 2,
                  activeListingsCount: 3,
                },
              },
            }),
            { status: 200 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderWithRoute('/items/lst_var');
    expect(await screen.findByText('معطف متعدد المقاسات')).toBeInTheDocument();
    expect(await screen.findByText('القياسات مطابقة للوصف')).toBeInTheDocument();
    // Buyers see the price twice: under the title, and beside the buy button.
    const pricesShown = viewer === 'guest' ? 1 : 2;
    expect(screen.getAllByText('₪120')).toHaveLength(pricesShown);
    expect(screen.queryByText('منتج مفحوص')).not.toBeInTheDocument();

    if (viewer === 'guest') {
      expect(screen.getByText(/سجّل الدخول للشراء/)).toBeInTheDocument();
      return;
    }
    expect(screen.getByRole('button', { name: 'إضافة للمفضلة' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /L.*أسود/ }));
    expect(await screen.findAllByText('₪95')).toHaveLength(pricesShown);
    expect(screen.getByText('منتج مفحوص')).toBeInTheDocument();
  });

  it('shows server disclosed bank fee, negative recoverable notice, and pure Arabic ledger/settlement labels on SellerStatementPage', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'usr_seller',
                aliasName: 'أم كريم',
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
        if (url.startsWith('/api/seller/statement')) {
          return new Response(
            JSON.stringify({
              payoutMethod: 'cash_shop',
              bankTransferFeeAgorot: 0,
              disclosedBankTransferFeeAgorot: 750,
              summary: {
                cutoffIso: '2026-12-20T12:00:00.000Z',
                grossRecordedAgorot: 10000,
                refundedAgorot: -10000,
                pendingEligibilityAgorot: 0,
                disputedHeldAgorot: 0,
                eligibleSalesGrossAgorot: 0,
                commissionNetAgorot: 0,
                inspectionDeductionsAgorot: 0,
                inboundDeductionsAgorot: 0,
                alreadyPaidOutAgorot: -9500,
                rawEligibleNetAgorot: -9500,
                eligiblePayableAgorot: 0,
                recoverableFromSellerAgorot: 9500,
                reconciliationDiffAgorot: 0,
              },
              nextPayout: null,
              payouts: [
                {
                  id: 'stl_inv',
                  sellerId: 'usr_seller',
                  periodStart: '2026-12-10T00:00:00.000Z',
                  periodEnd: '2026-12-17T00:00:00.000Z',
                  totalGrossAgorot: 10000,
                  totalCommissionAgorot: 500,
                  totalDeductionsAgorot: 0,
                  totalDisputedHeldAgorot: 0,
                  payableAgorot: 9500,
                  payoutMethod: 'cash_shop',
                  transferFeeAgorot: 0,
                  netDisbursedAgorot: 9500,
                  reconciliationDiffAgorot: 0,
                  status: 'invalidated',
                  invalidationReason: 'نزاع لاحق',
                  payoutReceiptRef: null,
                  paidAt: null,
                  createdAt: '2026-12-17T10:00:00.000Z',
                },
              ],
              entries: [
                {
                  id: 'ldg_1',
                  orderId: 'ord_1',
                  inspectionId: null,
                  entryType: 'platform_commission',
                  amountAgorot: -500,
                  eligibleAt: '2026-12-17T10:00:00.000Z',
                  descriptionAr: 'عمولة البيع القياسية (٥٪)',
                  createdAt: '2026-12-17T10:00:00.000Z',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderWithRoute('/statement');
    expect(await screen.findByText(/يوجد رصيد تسوية سالب مستحق الاسترداد قدره/)).toBeInTheDocument();
    expect(screen.getAllByText(/₪7\.50/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/₪95\.00/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/ملغاة لتغيّر الرصيد/)).toBeInTheDocument();
    expect(screen.getByText('عمولة المنصة')).toBeInTheDocument();
    expect(screen.queryByText('platform_commission')).not.toBeInTheDocument();
    expect(screen.queryByText('invalidated')).not.toBeInTheDocument();
  });

  it('renders Arabic inspection labels, Palestine timestamps, and server shipping fee on CartCheckoutPage', async () => {
    const expiryIso = new Date(Date.now() + 3600000).toISOString();
    const expectedFormattedDate = formatPalestineDateTime(expiryIso);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'usr_buyer',
                aliasName: 'هدى',
                area: 'جنين',
                role: 'user',
                phoneMasked: '+9705***111',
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
        if (url.startsWith('/api/cart')) {
          return new Response(JSON.stringify({ groups: [], defaultParcelDeliveryFeeAgorot: 2500 }), {
            status: 200,
          });
        }
        if (url.startsWith('/api/inspections/mine')) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: 'insp_1',
                  listingId: 'lst_1',
                  listingTitle: 'جاكيت صوف',
                  variantId: 'var_1',
                  sizeLabel: 'M',
                  status: 'report_ready',
                  feeAgorot: 500,
                  feeCollectionStatus: 'pending',
                  finding: 'match',
                  reportNotes: 'القياسات مطابقة تماماً للوصف.',
                  feePayer: 'buyer',
                  decisionExpiresAt: expiryIso,
                  createdAt: '2026-12-17T10:00:00.000Z',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url.startsWith('/api/offers/mine')) {
          return Response.json({ items: [{
            id: 'offer-1', buyerId: 'usr_buyer', listingTitle: 'سترة', sizeLabel: 'M',
            status: 'countered', turn: 'seller', offeredPriceAgorot: 8000,
            counterPriceAgorot: 8500, agreedPriceAgorot: null,
          }] });
        }
        if (url.startsWith('/api/orders/buyer')) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: 'ord_group_sample',
                  checkoutGroupId: 'grp_123',
                  sellerId: 'usr_s1',
                  sellerChannel: 'personal',
                  serviceMode: 'self',
                  fulfillmentMethod: 'hub_delivery',
                  status: 'confirmed_preparing',
                  subtotalAgorot: 10000,
                  quotedDeliveryFeeAgorot: 2000,
                  confirmByAt: '2026-12-18T10:00:00.000Z',
                  readyByAt: '2026-12-20T10:00:00.000Z',
                  createdAt: '2026-12-17T10:00:00.000Z',
                  items: [
                    {
                      id: 'oi_1',
                      titleArSnapshot: 'جاكيت صوف',
                      sizeLabel: 'M',
                      quantity: 1,
                      lineTotalAgorot: 10000,
                    },
                  ],
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url.startsWith('/api/orders/groups/grp_123')) {
          return new Response(
            JSON.stringify({
              group: {
                checkoutGroupId: 'grp_123',
                status: 'delayed_buyer_choice',
                consolidationExpiresAt: '2026-12-24T12:00:00.000Z',
                collectionExpiresAt: null,
                buyerDelayChoice: null,
                extraShippingConsentAgorot: 0,
              },
              defaultParcelDeliveryFeeAgorot: 2500,
              extraShippingFeeAgorot: 2500,
              orders: [],
            }),
            { status: 200 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderWithRoute('/orders');
    expect(await screen.findByText('تقرير الفحص جاهز لقرارك')).toBeInTheDocument();
    expect(screen.getByText(/مطابق للوصف والقياسات/)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(expectedFormattedDate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeInTheDocument();
    expect(await screen.findByText(/تأخر أحد البائعين — يرجى اختيار الإجراء/)).toBeInTheDocument();
    expect(screen.getByText('مؤكد — قيد التجهيز')).toBeInTheDocument();
    expect(screen.getAllByText(/توصيل مُجمّع من المركز/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/₪20/)).toBeInTheDocument();
    expect(screen.getByText(/₪25/)).toBeInTheDocument();
    expect(await screen.findByText(/آخر عرض مقابل/)).toHaveTextContent('₪85');
    expect(screen.queryByText(/عرض البائع المقابل/)).not.toBeInTheDocument();
    expect(screen.queryByText('report_ready')).not.toBeInTheDocument();
    expect(screen.queryByText('confirmed_preparing')).not.toBeInTheDocument();
    expect(screen.queryByText('delayed_buyer_choice')).not.toBeInTheDocument();
  });

  it('clears cached TanStack Query data across account logout on AuthPage', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['seller-statement', 'usr_old'], { stale: true });

    let loggedOut = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith('/api/auth/logout') && init?.method === 'POST') {
          loggedOut = true;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.startsWith('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              user: loggedOut
                ? null
                : {
                    id: 'usr_old',
                    aliasName: 'أم سارة',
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
        return new Response('{}', { status: 404 });
      }),
    );

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/auth']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('حسابك موثّق وجاهز')).toBeInTheDocument();
    expect(queryClient.getQueryData(['seller-statement', 'usr_old'])).toEqual({ stale: true });

    fireEvent.click(screen.getByRole('button', { name: 'تسجيل الخروج' }));
    expect(await screen.findByLabelText('رقم هاتفك')).toBeInTheDocument();
    await waitFor(() => {
      expect(queryClient.getQueryData(['seller-statement', 'usr_old'])).toBeUndefined();
    });
  });
});
