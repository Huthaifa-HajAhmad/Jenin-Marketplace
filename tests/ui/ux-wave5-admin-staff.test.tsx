// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';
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
