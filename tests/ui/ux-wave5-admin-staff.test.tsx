// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';
import { ListingsQueue } from '../../src/web/components/admin/ListingsQueue';
import { ManagedIntakeForm } from '../../src/web/components/admin/ManagedIntakeForm';
import type { AdminOrder } from '../../src/web/components/admin/OrderRow';
import { OrdersQueue } from '../../src/web/components/admin/OrdersQueue';
import { WelcomeStep } from '../../src/web/components/auth/onboarding/WelcomeStep';

const STAFF = {
  id: 'usr_stf', aliasName: 'موظف', area: 'جنين', role: 'staff' as const,
  phoneMasked: '+9705***111', phoneVerified: true, isAdultConfirmed: true,
  isApprovedMerchant: false, merchantApplicationStatus: 'none' as const, shopName: null, isFlagged: false,
};
const ADMIN = { ...STAFF, id: 'usr_adm', aliasName: 'المدير', role: 'admin' as const };

afterEach(() => { cleanup(); window.sessionStorage.clear(); vi.unstubAllGlobals(); });

function renderRoute(path: string, mockFetch: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => mockFetch(String(input), init)));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('renders 3-tab /admin workspace, gates SystemStatusCard to admin, shows DonationDeliveriesQueue, and enforces 2-step rejection', async () => {
  renderRoute('/admin', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: STAFF, staffWhatsapp: true, staffReceipts: false });
    if (url.startsWith('/api/nav-counts')) {
      return Response.json({
        unreadNotifications: 0, cartItems: 0, unreadMessages: 0, buyerActionable: 0,
        admin: { pendingListings: 1, pendingMerchants: 0, pendingReports: 0, pendingPayments: 0, openDisputes: 2, pendingPhoneRequests: 1, ordersAtHub: 1, totalActionable: 3 },
      });
    }
    if (url.startsWith('/api/admin/moderation/listings')) {
      return Response.json({
        items: [{
          id: 'l_mg1', titleAr: 'معطف للمعاينة', category: 'jackets', sellerChannel: 'personal',
          listingType: 'sale', serviceMode: 'managed', priceAgorot: 10000, regularPriceAgorot: null, discountPct: null,
          area: 'جنين', moderationStatus: 'pending_review', archiveReason: null, managedIntakeAt: null,
          createdAt: new Date().toISOString(), sellerAlias: 'سارة', shopName: null, isApprovedMerchant: false,
          thumbUrl: null, photoCount: 0, missingMeasurements: ['chestWidthCm', 'lengthCm'],
        }],
      });
    }
    if (url.startsWith('/api/admin/donations/deliveries')) {
      return Response.json({
        items: [{
          id: 'dr_1', listingId: 'ld_1', listingTitleAr: 'عباية شتوية', status: 'selected', deliveryFeeAgorot: 2000,
          deliveryArea: 'قباطية', deliveryLandmark: 'قرب المسجد الكبير', deliveryPhone: '+970599123456',
          requesterAlias: 'مستلم', donorAlias: 'متبرع', reservedAt: new Date().toISOString(), completedAt: null,
        }],
      });
    }
    if (url.startsWith('/api/admin/orders?state=open')) {
      return Response.json({
        total: 1,
        items: [{
          id: 'ord_1', checkoutGroupId: 'grp_1', buyerId: 'b1', sellerId: 's1', sellerDisplayName: 'بوتيك النور',
          sellerChannel: 'personal', serviceMode: 'self', fulfillmentMethod: 'shop_pickup', status: 'confirmed_preparing',
          custodyStatus: 'at_hub', paymentStatus: 'outstanding', subtotalAgorot: 9000, isDisputed: false, disputeReason: null,
          buyerAlias: 'ندى', buyerPhone: '+970599887766', isParcelIncomplete: true, collectionExpiresAt: null, delivery: null,
          confirmByAt: new Date().toISOString(), readyByAt: new Date().toISOString(), createdAt: new Date().toISOString(),
          items: [{ id: 'i1', titleArSnapshot: 'جاكيت', sizeLabel: 'M', colorAr: 'أزرق', quantity: 1, unitPriceAgorot: 9000, lineTotalAgorot: 9000 }],
        }],
      });
    }
    if (url.startsWith('/api/admin/phone-requests')) {
      return Response.json({
        items: [{
          reference: 'ref_a', phoneE164: '+970599000011', name: 'المدير', isMember: true, isAdmin: true,
          createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600_000).toISOString(),
        }],
      });
    }
    if (url.startsWith('/api/admin/settlements')) return Response.json({ settlements: [], eligibleSellers: [] });
    return Response.json({ items: [], total: 0 });
  });

  // 3 tabs visible
  expect(await screen.findByRole('tab', { name: /التشغيل اليومي/ })).toBeVisible();
  expect(screen.getByRole('tab', { name: /الصندوق والتسويات/ })).toBeVisible();
  expect(screen.getByRole('tab', { name: /إعدادات المحل والفريق/ })).toBeVisible();

  // Donation delivery queue + incomplete parcel + buyerPhone + hidden GroupControls (collectionExpiresAt null)
  expect(await screen.findByText('قرب المسجد الكبير')).toBeVisible();
  expect(screen.getByText('بوتيك النور')).toBeVisible();
  expect(screen.getByText('+970599887766')).toBeVisible();
  expect(screen.getByText(/طرد غير مكتمل/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'تمديد مهلة الاستلام' })).toBeNull();

  // 2-step listing rejection
  fireEvent.click(screen.getByRole('button', { name: 'رفض' }));
  expect(await screen.findByRole('button', { name: 'تأكيد الرفض' })).toBeVisible();

  // Team tab: SystemStatusCard hidden for staff, admin phone badge shown
  fireEvent.click(screen.getByRole('tab', { name: /إعدادات المحل والفريق/ }));
  expect(screen.queryByText('معاينة ألوان المتجر')).not.toBeInTheDocument();
  expect(screen.queryByText('حالة النظام والنسخ الاحتياطي')).toBeNull();
  expect(await screen.findByText('يتطلب صلاحية مدير')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'وصلت رسالته' })).toBeNull();
});

it('shows staff default disputes tab, admin CTA in WelcomeStep, and URL-synced read-only owner-hours on /reports for staff', async () => {
  renderRoute('/disputes', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: STAFF });
    if (url.startsWith('/api/admin/disputes')) {
      return Response.json({
        items: [{
          id: 'dsp_staff_1', orderId: 'o1', buyerId: 'b1', sellerId: 's1', openedById: 'b1', openedByRole: 'buyer',
          reason: 'undisclosed_defect', requestedRemedy: 'full_refund', detailsAr: 'شكوى الإدارة الافتراضية',
          evidence: [], disputedAmountAgorot: 9000, holdActive: true, status: 'open_awaiting_response',
          responseDueAt: new Date(Date.now() + 86_400_000).toISOString(), isResponseOverdue: false,
          refundProcessingStatus: 'none', appealCount: 0, canAppeal: false, responseCount: 0,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        }],
      });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByRole('tab', { name: /قضايا الإدارة/ })).toHaveAttribute('aria-selected', 'true');
  cleanup();

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/auth']}>
        <WelcomeStep user={ADMIN} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByRole('button', { name: 'الذهاب إلى لوحة الإدارة' })).toBeVisible();
  cleanup();

  renderRoute('/reports?report=owner_time_capacity', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: STAFF });
    if (url.startsWith('/api/admin/staff-reports')) {
      return Response.json({
        generatedAt: '2026-12-18T12:00:00.000Z',
        period: { fromDate: null, toDate: null, fromIso: null, toIso: null },
        reports: {
          commercial_revenue: {
            completedPaidOrdersCount: 1, completedItemsCount: 1, grossMerchandiseAgorot: 5000,
            refundedPrincipalAgorot: 0, netMerchandiseAgorot: 5000, averageOrderValueAgorot: 5000,
            averageItemValueAgorot: 5000, standardFeeAgorot: 500, managedFeeAgorot: 0,
            inspectionFeeRevenueAgorot: 0, reversedCommissionAgorot: 0, netFeeRevenueAgorot: 500,
            effectiveTakeRatePct: 10, passedThroughDeliveryAgorot: 0,
          },
          marketplace_inventory: {
            availableListingsCount: 1, totalSaleListingsCreatedCount: 1, totalPhysicalUnits: 1,
            availableUnits: 1, soldListingsCount: 0, sellThrough: { numerator: 0, denominator: 1, ratePct: 0 },
            avgTimeToSaleHours: null, byChannel: { personalListings: 1, merchantListings: 0 },
            byServiceMode: { selfListings: 1, managedListings: 0 },
          },
          buyer_seller_retention: {
            registeredAccountsCount: 2, activeSellersCount: 1, participatingMerchantsCount: 0,
            uniqueCompletedBuyersCount: 1, repeatBuyersCount: 0, repeatBuyerRate: { numerator: 0, denominator: 1, ratePct: 0 },
            revealedPublicReviewsCount: 0, averageSellerRating: null,
          },
          delivery_sla_refusals: {
            attemptedDeliveriesCount: 0, successfulDeliveriesCount: 0, deliverySuccessRate: { numerator: 0, denominator: 0, ratePct: 0 },
            shopPickupCompletedCount: 1, hubDeliveryCompletedCount: 0, directCourierCompletedCount: 0,
            cancelledOrdersCount: 0, cancellationRate: { numerator: 0, denominator: 1, ratePct: 0 },
            lateSellerConfirmationsCount: 0, avgPreparationHours: null,
            refusals: { totalEvents: 0, justifiedRefusals: 0, unjustifiedRefusals: 0, noShows: 0, emergencyExceptions: 0, unjustifiedRefusalRate: { numerator: 0, denominator: 0, ratePct: 0 } },
          },
          inspection_rates: {
            totalRequestsCount: 0, completedReportsCount: 0, matchCount: 0, disclosedFlawCount: 0, materialMismatchCount: 0,
            passRate: { numerator: 0, denominator: 0, ratePct: 0 }, mismatchRate: { numerator: 0, denominator: 0, ratePct: 0 },
            buyerProceededCount: 0, buyerDeclinedCount: 0, expiredCount: 0,
            feePayerBreakdown: { requesterPaidCount: 0, sellerPaidCount: 0 }, collectedInspectionFeesAgorot: 0,
          },
          disputes_refunds: {
            totalDisputesCount: 0, openDisputesCount: 0, resolvedDisputesCount: 0, appealedDisputesCount: 0,
            disputeRate: { numerator: 0, denominator: 1, ratePct: 0 }, activeDisputedHeldAgorot: 0,
            refundAllocationsCount: 0, totalRefundedPrincipalAgorot: 0, totalDeliveryRefundedAgorot: 0,
            totalCommissionReversedAgorot: 0, byReason: [], byRemedy: [],
          },
          cash_settlement_reconciliation: {
            cashEventsCount: 0, expectedCashAgorot: 0, actualCashAgorot: 0, cashVarianceAgorot: 0, byCustodian: [],
            settlements: {
              totalCount: 0, readyCount: 0, paidCount: 0, invalidatedCount: 0,
              totalPayableAgorot: 0, totalTransferFeesAgorot: 0, totalNetDisbursedAgorot: 0,
              totalDisputedHeldAgorot: 0, totalPendingEligibilityAgorot: 0, totalReconciliationDiffAgorot: 0, unreconciledCount: 0,
            },
          },
          owner_time_capacity: {
            entriesCount: 1, ownerMinutes: 120, ownerHours: 2, volunteerDevMinutes: 0, volunteerDevHours: 0,
            totalExpensesAgorot: 0, netFeeRevenueAgorot: 5000, operatingIncomeAgorot: 5000,
            earningsPerOwnerHourAgorot: 2500, minutesPerCompletedOrder: 20, byCategory: [],
          },
          anonymous_donations: {
            requestsTableAvailable: true, activeDonationListingsCount: 0, totalDonationListingsCount: 0,
            participatingDonorsCount: 0, pendingRequestsCount: 0, selectedRequestsCount: 0,
            completedDonationsCount: 0, uniqueRequestersCount: 0, completionRate: { numerator: 0, denominator: 0, ratePct: 0 }, byCategory: [],
          },
        },
      });
    }
    return Response.json({ entries: [] });
  });
  expect((await screen.findAllByText(/ساعات التشغيل/))[0]).toBeVisible();
  expect(screen.queryByRole('button', { name: /حفظ|تسجيل/ })).toBeNull();
});

function makeOrder(overrides: Partial<AdminOrder> & Pick<AdminOrder, 'id' | 'buyerAlias'>): AdminOrder {
  const nowIso = new Date().toISOString();
  return {
    checkoutGroupId: 'grp_shared', buyerId: 'b1', sellerId: 's1', sellerDisplayName: 'بائع',
    sellerChannel: 'personal', serviceMode: 'self', fulfillmentMethod: 'shop_pickup',
    status: 'confirmed_preparing', custodyStatus: 'at_hub', paymentStatus: 'outstanding',
    subtotalAgorot: 9000, isDisputed: false, disputeReason: null, buyerPhone: '+970599000012',
    isParcelIncomplete: false, collectionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    delivery: null, confirmByAt: nowIso, readyByAt: nowIso, createdAt: nowIso,
    items: [{ id: 'it1', titleArSnapshot: 'معطف', sizeLabel: 'M', colorAr: 'أسود', quantity: 1, unitPriceAgorot: 9000, lineTotalAgorot: 9000 }],
    ...overrides,
  };
}

it('Wave 5 remediation: safely handles unknown /reports URL params, links /admin tabpanels, refreshes courier cash, and surfaces order errors', async () => {
  // M2: unknown report and preset must fall back instead of crashing
  renderRoute('/reports?report=unknown&preset=bogus', (url) => {
    if (url.startsWith('/api/auth/me')) return Response.json({ user: STAFF });
    if (url.startsWith('/api/admin/staff-reports')) {
      return Response.json({
        generatedAt: '2026-12-18T12:00:00.000Z',
        period: { fromDate: null, toDate: null, fromIso: null, toIso: null },
        reports: {
          commercial_revenue: {
            completedPaidOrdersCount: 0, completedItemsCount: 0, grossMerchandiseAgorot: 0,
            refundedPrincipalAgorot: 0, netMerchandiseAgorot: 0, averageOrderValueAgorot: 0,
            averageItemValueAgorot: 0, standardFeeAgorot: 0, managedFeeAgorot: 0,
            inspectionFeeRevenueAgorot: 0, reversedCommissionAgorot: 0, netFeeRevenueAgorot: 0,
            effectiveTakeRatePct: 0, passedThroughDeliveryAgorot: 0,
          },
          marketplace_inventory: {
            availableListingsCount: 0, totalSaleListingsCreatedCount: 0, totalPhysicalUnits: 0,
            availableUnits: 0, soldListingsCount: 0, sellThrough: { numerator: 0, denominator: 0, ratePct: 0 },
            avgTimeToSaleHours: null, byChannel: { personalListings: 0, merchantListings: 0 },
            byServiceMode: { selfListings: 0, managedListings: 0 },
          },
          buyer_seller_retention: {
            registeredAccountsCount: 0, activeSellersCount: 0, participatingMerchantsCount: 0,
            uniqueCompletedBuyersCount: 0, repeatBuyersCount: 0, repeatBuyerRate: { numerator: 0, denominator: 0, ratePct: 0 },
            revealedPublicReviewsCount: 0, averageSellerRating: null,
          },
          delivery_sla_refusals: {
            attemptedDeliveriesCount: 0, successfulDeliveriesCount: 0, deliverySuccessRate: { numerator: 0, denominator: 0, ratePct: 0 },
            shopPickupCompletedCount: 0, hubDeliveryCompletedCount: 0, directCourierCompletedCount: 0,
            cancelledOrdersCount: 0, cancellationRate: { numerator: 0, denominator: 0, ratePct: 0 },
            lateSellerConfirmationsCount: 0, avgPreparationHours: null,
            refusals: { totalEvents: 0, justifiedRefusals: 0, unjustifiedRefusals: 0, noShows: 0, emergencyExceptions: 0, unjustifiedRefusalRate: { numerator: 0, denominator: 0, ratePct: 0 } },
          },
          inspection_rates: {
            totalRequestsCount: 0, completedReportsCount: 0, matchCount: 0, disclosedFlawCount: 0, materialMismatchCount: 0,
            passRate: { numerator: 0, denominator: 0, ratePct: 0 }, mismatchRate: { numerator: 0, denominator: 0, ratePct: 0 },
            buyerProceededCount: 0, buyerDeclinedCount: 0, expiredCount: 0,
            feePayerBreakdown: { requesterPaidCount: 0, sellerPaidCount: 0 }, collectedInspectionFeesAgorot: 0,
          },
          disputes_refunds: {
            totalDisputesCount: 0, openDisputesCount: 0, resolvedDisputesCount: 0, appealedDisputesCount: 0,
            disputeRate: { numerator: 0, denominator: 0, ratePct: 0 }, activeDisputedHeldAgorot: 0,
            refundAllocationsCount: 0, totalRefundedPrincipalAgorot: 0, totalDeliveryRefundedAgorot: 0,
            totalCommissionReversedAgorot: 0, byReason: [], byRemedy: [],
          },
          cash_settlement_reconciliation: {
            cashEventsCount: 0, expectedCashAgorot: 0, actualCashAgorot: 0, cashVarianceAgorot: 0, byCustodian: [],
            settlements: {
              totalCount: 0, readyCount: 0, paidCount: 0, invalidatedCount: 0,
              totalPayableAgorot: 0, totalTransferFeesAgorot: 0, totalNetDisbursedAgorot: 0,
              totalDisputedHeldAgorot: 0, totalPendingEligibilityAgorot: 0, totalReconciliationDiffAgorot: 0, unreconciledCount: 0,
            },
          },
          owner_time_capacity: {
            entriesCount: 0, ownerMinutes: 0, ownerHours: 0, volunteerDevMinutes: 0, volunteerDevHours: 0,
            totalExpensesAgorot: 0, netFeeRevenueAgorot: 0, operatingIncomeAgorot: 0,
            earningsPerOwnerHourAgorot: 0, minutesPerCompletedOrder: null, byCategory: [],
          },
          anonymous_donations: {
            requestsTableAvailable: true, activeDonationListingsCount: 0, totalDonationListingsCount: 0,
            participatingDonorsCount: 0, pendingRequestsCount: 0, selectedRequestsCount: 0,
            completedDonationsCount: 0, uniqueRequestersCount: 0, completionRate: { numerator: 0, denominator: 0, ratePct: 0 }, byCategory: [],
          },
        },
      });
    }
    return Response.json({ items: [] });
  });
  expect(await screen.findByRole('heading', { name: 'تقارير التشغيل' })).toBeVisible();
  expect(await screen.findByRole('button', { name: 'عرض التقارير الفارغة' })).toBeVisible();
  cleanup();

  // M4 + L2: AdminDashboard tabpanels linked via aria-controls, order error shown, manual refresh refetches courier cash + donation deliveries
  const calls: string[] = [];
  renderRoute('/admin', (url) => {
    calls.push(url);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: STAFF, staffWhatsapp: true, staffReceipts: false });
    if (url.startsWith('/api/admin/orders?state=open')) return Response.json({ error: 'تعذر تحميل الطلبات' }, { status: 500 });
    if (url.startsWith('/api/admin/settlements')) return Response.json({ settlements: [], eligibleSellers: [] });
    return Response.json({ items: [], total: 0 });
  });

  const opsTab = await screen.findByRole('tab', { name: /التشغيل اليومي/ });
  const financeTab = screen.getByRole('tab', { name: /الصندوق والتسويات/ });
  const teamTab = screen.getByRole('tab', { name: /إعدادات المحل والفريق/ });
  for (const tab of [opsTab, financeTab, teamTab]) {
    const panelId = tab.getAttribute('aria-controls');
    expect(panelId).toBeTruthy();
    const panel = document.getElementById(panelId!);
    expect(panel).toHaveAttribute('role', 'tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', tab.id);
  }
  expect(await screen.findByText('تعذر تحميل الطلبات')).toBeVisible();

  const courierBefore = calls.filter((u) => u.startsWith('/api/admin/courier-cash')).length;
  const deliveriesBefore = calls.filter((u) => u.startsWith('/api/admin/donations/deliveries')).length;
  fireEvent.click(screen.getByRole('button', { name: 'تحديث' }));
  await waitFor(() => {
    expect(calls.filter((u) => u.startsWith('/api/admin/courier-cash')).length).toBeGreaterThan(courierBefore);
    expect(calls.filter((u) => u.startsWith('/api/admin/donations/deliveries')).length).toBeGreaterThan(deliveriesBefore);
  });
});

it('Wave 5 remediation: keeps OrdersQueue pagination and group controls under filtering, resets hidden filters, parses Arabic decimals, and requires intake for incomplete managed listings', async () => {
  // M3: pagination stays visible when filtered results are empty; group controls move to visible sibling; shrinking to 1 shows the order
  const loadMore = vi.fn();
  const orderA = makeOrder({ id: 'ord_a', buyerAlias: 'سلمى' });
  const orderB = makeOrder({ id: 'ord_b', buyerAlias: 'طارق' });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (ui: React.ReactNode) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(wrap(
    <OrdersQueue
      open={{ orders: [orderA, orderB], total: 3, loadMore }}
      finished={{ orders: [], total: 0 }}
      staffReceipts={false}
    />,
  ));

  const search = screen.getByLabelText('بحث في الطلبات');
  fireEvent.change(search, { target: { value: 'طارق' } });
  expect(screen.getByText('طارق')).toBeVisible();
  expect(screen.queryByText('سلمى')).toBeNull();
  expect(screen.getByRole('button', { name: 'تمديد مهلة الاستلام' })).toBeVisible();

  fireEvent.change(search, { target: { value: 'غير-موجود' } });
  expect(screen.getByRole('button', { name: 'عرض طلبات أقدم' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'عرض طلبات أقدم' }));
  expect(loadMore).toHaveBeenCalledTimes(1);

  rerender(wrap(
    <OrdersQueue
      open={{ orders: [orderA], total: 1 }}
      finished={{ orders: [], total: 0 }}
      staffReceipts={false}
    />,
  ));
  expect(screen.queryByLabelText('بحث في الطلبات')).toBeNull();
  expect(screen.getByText('سلمى')).toBeVisible();
  cleanup();

  // H1-UI: post-intake managed listing missing measurements still exposes ManagedIntakeForm trigger
  render(wrap(
    <ListingsQueue
      status="pending_review"
      onStatusChange={() => {}}
      items={[{
        id: 'l_recheck', titleAr: 'معطف بدون قياسات', category: 'jackets', sellerChannel: 'personal',
        listingType: 'sale', serviceMode: 'managed', priceAgorot: 10000, regularPriceAgorot: null, discountPct: null,
        area: 'جنين', moderationStatus: 'pending_review', archiveReason: null, managedIntakeAt: new Date().toISOString(),
        createdAt: new Date().toISOString(), sellerAlias: 'سارة', shopName: null, isApprovedMerchant: false,
        thumbUrl: '/uploads/t1.webp', photoCount: 1, missingMeasurements: ['chestWidthCm', 'lengthCm'],
      }]}
    />,
  ));
  expect(screen.getByRole('button', { name: /استلام وفحص خلّيها علينا/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'موافقة' })).toBeNull();
  cleanup();

  // M5: ManagedIntakeForm parses Arabic decimal separator ٫ and rejects trailing junk like 45abc
  let submittedBody: unknown;
  vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    submittedBody = init?.body ? JSON.parse(String(init.body)) : undefined;
    return Response.json({ ok: true, listingId: 'l_m5', moderationStatus: 'active', managedIntakeAt: new Date().toISOString() });
  }));
  render(wrap(
    <ManagedIntakeForm
      listingId="l_m5"
      existingPhotoCount={1}
      missingMeasurements={['chestWidthCm', 'lengthCm']}
      onCancel={() => {}}
    />,
  ));
  const [chest, length] = screen.getAllByRole('textbox');
  fireEvent.change(chest!, { target: { value: '45abc' } });
  fireEvent.change(length!, { target: { value: '٦٢٫٢٥' } });
  expect(screen.getByRole('button', { name: 'حفظ وتفعيل الإعلان' })).toBeDisabled();

  fireEvent.change(chest!, { target: { value: '٤٥٫٥' } });
  const submitBtn = screen.getByRole('button', { name: 'حفظ وتفعيل الإعلان' });
  expect(submitBtn).toBeEnabled();
  fireEvent.click(submitBtn);
  await waitFor(() => {
    expect(submittedBody).toEqual({ measurements: { chestWidthCm: 45.5, lengthCm: 62.25 } });
  });
});
