// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REPORT_TITLES_AR, type StaffReportsBundle } from '../../src/domain/reports/types';
import { ReportsPage } from '../../src/web/pages/ReportsPage';

function renderReportsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reports']}>
        <ReportsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const SAMPLE_BUNDLE: StaffReportsBundle = {
  generatedAt: '2026-12-18T12:00:00.000Z',
  period: { fromDate: null, toDate: null, fromIso: null, toIso: null },
  reports: {
    commercial_revenue: {
      completedPaidOrdersCount: 5,
      completedItemsCount: 6,
      grossMerchandiseAgorot: 50000,
      refundedPrincipalAgorot: 5000,
      netMerchandiseAgorot: 45000,
      averageOrderValueAgorot: 10000,
      averageItemValueAgorot: 8333,
      standardFeeAgorot: 1500,
      managedFeeAgorot: 4000,
      inspectionFeeRevenueAgorot: 500,
      reversedCommissionAgorot: 250,
      netFeeRevenueAgorot: 5750,
      effectiveTakeRatePct: 12.8,
      passedThroughDeliveryAgorot: 3000,
    },
    marketplace_inventory: {
      availableListingsCount: 14,
      totalSaleListingsCreatedCount: 20,
      totalPhysicalUnits: 18,
      availableUnits: 16,
      soldListingsCount: 6,
      sellThrough: { numerator: 6, denominator: 20, ratePct: 30 },
      avgTimeToSaleHours: 36.5,
      byChannel: { personalListings: 9, merchantListings: 5 },
      byServiceMode: { selfListings: 11, managedListings: 3 },
    },
    buyer_seller_retention: {
      registeredAccountsCount: 40,
      activeSellersCount: 12,
      participatingMerchantsCount: 4,
      uniqueCompletedBuyersCount: 10,
      repeatBuyersCount: 3,
      repeatBuyerRate: { numerator: 3, denominator: 10, ratePct: 30 },
      revealedPublicReviewsCount: 8,
      averageSellerRating: 4.85,
    },
    delivery_sla_refusals: {
      attemptedDeliveriesCount: 10,
      successfulDeliveriesCount: 9,
      deliverySuccessRate: { numerator: 9, denominator: 10, ratePct: 90 },
      shopPickupCompletedCount: 4,
      hubDeliveryCompletedCount: 3,
      directCourierCompletedCount: 2,
      cancelledOrdersCount: 1,
      cancellationRate: { numerator: 1, denominator: 10, ratePct: 10 },
      lateSellerConfirmationsCount: 1,
      avgPreparationHours: 14.2,
      refusals: {
        totalEvents: 2,
        justifiedRefusals: 1,
        unjustifiedRefusals: 1,
        noShows: 0,
        emergencyExceptions: 0,
        unjustifiedRefusalRate: { numerator: 1, denominator: 10, ratePct: 10 },
      },
    },
    inspection_rates: {
      totalRequestsCount: 4,
      completedReportsCount: 4,
      matchCount: 3,
      disclosedFlawCount: 0,
      materialMismatchCount: 1,
      passRate: { numerator: 3, denominator: 4, ratePct: 75 },
      mismatchRate: { numerator: 1, denominator: 4, ratePct: 25 },
      buyerProceededCount: 3,
      buyerDeclinedCount: 1,
      expiredCount: 0,
      feePayerBreakdown: { requesterPaidCount: 3, sellerPaidCount: 1 },
      collectedInspectionFeesAgorot: 2000,
    },
    disputes_refunds: {
      totalDisputesCount: 1,
      openDisputesCount: 0,
      resolvedDisputesCount: 1,
      appealedDisputesCount: 0,
      disputeRate: { numerator: 1, denominator: 5, ratePct: 20 },
      activeDisputedHeldAgorot: 0,
      refundAllocationsCount: 1,
      totalRefundedPrincipalAgorot: 5000,
      totalDeliveryRefundedAgorot: 0,
      totalCommissionReversedAgorot: 250,
      byReason: [{ reason: 'undisclosed_defect', count: 1 }],
      byRemedy: [{ remedy: 'partial_refund', count: 1 }],
    },
    cash_settlement_reconciliation: {
      cashEventsCount: 5,
      expectedCashAgorot: 53000,
      actualCashAgorot: 53000,
      cashVarianceAgorot: 0,
      byCustodian: [],
      settlements: {
        totalCount: 2,
        readyCount: 1,
        paidCount: 1,
        invalidatedCount: 0,
        totalPayableAgorot: 39000,
        totalTransferFeesAgorot: 0,
        totalNetDisbursedAgorot: 20000,
        totalDisputedHeldAgorot: 0,
        totalPendingEligibilityAgorot: 5000,
        totalReconciliationDiffAgorot: 0,
        unreconciledCount: 0,
      },
    },
    owner_time_capacity: {
      entriesCount: 1,
      ownerMinutes: 120,
      ownerHours: 2,
      volunteerDevMinutes: 60,
      volunteerDevHours: 1,
      totalExpensesAgorot: 1000,
      netFeeRevenueAgorot: 5750,
      operatingIncomeAgorot: 4750,
      earningsPerOwnerHourAgorot: 2375,
      minutesPerCompletedOrder: 24,
      byCategory: [],
    },
    anonymous_donations: {
      requestsTableAvailable: true,
      activeDonationListingsCount: 3,
      totalDonationListingsCount: 5,
      participatingDonorsCount: 4,
      pendingRequestsCount: 2,
      selectedRequestsCount: 1,
      completedDonationsCount: 2,
      uniqueRequestersCount: 4,
      completionRate: { numerator: 2, denominator: 5, ratePct: 40 },
      byCategory: [],
    },
  },
};

describe('DV-05C Arabic RTL ReportsPage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows staff-only gate for non-staff users', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).startsWith('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              user: { id: 'u1', aliasName: 'مشتري', role: 'user', phoneVerified: true },
            }),
            { status: 200 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderReportsPage();
    expect(await screen.findByText('تقارير التشغيل')).toBeInTheDocument();
    expect(screen.getByText('تسجيل الدخول بحساب الإدارة')).toBeInTheDocument();
  });

  it('renders all 9 Arabic RTL staff reports and submits owner hours entry', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: { id: 'u_admin', aliasName: 'المالك', role: 'admin', phoneVerified: true },
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/admin/staff-reports')) {
        return new Response(JSON.stringify(SAMPLE_BUNDLE), { status: 200 });
      }
      if (url.startsWith('/api/admin/owner-hours') && !init?.method) {
        return new Response(
          JSON.stringify({
            period: { fromDate: null, toDate: null, fromIso: null, toIso: null },
            entries: [
              {
                id: 'ohr_1',
                workDate: '2026-12-18',
                category: 'intake_inspection',
                durationMinutes: 120,
                isVolunteerDev: false,
                expenseAgorot: 1000,
                notesAr: 'فحص قطع صباحي',
                recordedById: 'u_admin',
                createdAt: '2026-12-18T10:00:00.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === '/api/admin/owner-hours' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            entry: {
              id: 'ohr_2',
              workDate: '2026-12-18',
              category: 'managed_listing',
              durationMinutes: 90,
              isVolunteerDev: false,
              expenseAgorot: 500,
              notesAr: 'تصوير بالنيابة',
              recordedById: 'u_admin',
              createdAt: '2026-12-18T12:00:00.000Z',
            },
          }),
          { status: 201 },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderReportsPage();

    expect(await screen.findByText('تقارير التشغيل')).toBeInTheDocument();
    expect(await screen.findByText('الإيرادات التجارية ومعدل العمولة', { selector: 'h2' })).toBeInTheDocument();
    expect(screen.getByText('ملخص التبرعات (إحصاءات مجمّعة)', { selector: 'h2' })).toBeInTheDocument();
    expect(screen.getByText('إحصاءات مجمّعة — بلا هويات')).toBeInTheDocument();
    expect(screen.getByText('فحص قطع صباحي')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/فحص 4 قطع/), {
      target: { value: 'تصوير بالنيابة' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تسجيل الساعات' }));

    expect(
      await screen.findByText('تم تسجيل ساعات العمل والمصاريف وتحديث العائد بالساعة.'),
    ).toBeInTheDocument();

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find(
        ([u, i]) => String(u) === '/api/admin/owner-hours' && i?.method === 'POST',
      );
      expect(postCall).toBeTruthy();
    });
  });

  it('shows a compact summary first, hides empty reports in the all view behind a toggle, keeps owner hours reachable, and shows an empty report when picked directly', async () => {
    const emptyBundle: StaffReportsBundle = {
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
          attemptedDeliveriesCount: 0, successfulDeliveriesCount: 0,
          deliverySuccessRate: { numerator: 0, denominator: 0, ratePct: 0 },
          shopPickupCompletedCount: 0, hubDeliveryCompletedCount: 0, directCourierCompletedCount: 0,
          cancelledOrdersCount: 0, cancellationRate: { numerator: 0, denominator: 0, ratePct: 0 },
          lateSellerConfirmationsCount: 0, avgPreparationHours: null,
          refusals: { totalEvents: 0, justifiedRefusals: 0, unjustifiedRefusals: 0, noShows: 0, emergencyExceptions: 0, unjustifiedRefusalRate: { numerator: 0, denominator: 0, ratePct: 0 } },
        },
        inspection_rates: {
          totalRequestsCount: 0, completedReportsCount: 0, matchCount: 0, disclosedFlawCount: 0,
          materialMismatchCount: 0, passRate: { numerator: 0, denominator: 0, ratePct: 0 },
          mismatchRate: { numerator: 0, denominator: 0, ratePct: 0 }, buyerProceededCount: 0,
          buyerDeclinedCount: 0, expiredCount: 0, feePayerBreakdown: { requesterPaidCount: 0, sellerPaidCount: 0 },
          collectedInspectionFeesAgorot: 0,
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
            totalCount: 0, readyCount: 0, paidCount: 0, invalidatedCount: 0, totalPayableAgorot: 0,
            totalTransferFeesAgorot: 0, totalNetDisbursedAgorot: 0, totalDisputedHeldAgorot: 0,
            totalPendingEligibilityAgorot: 0, totalReconciliationDiffAgorot: 0, unreconciledCount: 0,
          },
        },
        owner_time_capacity: {
          entriesCount: 0, ownerMinutes: 0, ownerHours: 0, volunteerDevMinutes: 0, volunteerDevHours: 0,
          totalExpensesAgorot: 0, netFeeRevenueAgorot: 0, operatingIncomeAgorot: 0,
          earningsPerOwnerHourAgorot: null, minutesPerCompletedOrder: null, byCategory: [],
        },
        anonymous_donations: {
          requestsTableAvailable: true, activeDonationListingsCount: 0, totalDonationListingsCount: 0,
          participatingDonorsCount: 0, pendingRequestsCount: 0, selectedRequestsCount: 0,
          completedDonationsCount: 0, uniqueRequestersCount: 0, completionRate: { numerator: 0, denominator: 0, ratePct: 0 },
          byCategory: [],
        },
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/auth/me')) {
          return Response.json({ user: { id: 'u_admin', aliasName: 'المالك', role: 'admin', phoneVerified: true } });
        }
        if (url.startsWith('/api/admin/staff-reports')) return Response.json(emptyBundle);
        if (url.startsWith('/api/admin/owner-hours')) {
          return Response.json({ period: { fromDate: null, toDate: null, fromIso: null, toIso: null }, entries: [] });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderReportsPage();

    expect(await screen.findByText('الطلبات المكتملة')).toBeInTheDocument();
    expect(screen.getByText('صافي المبيعات')).toBeInTheDocument();
    expect(screen.getByText('صافي دخل المنصة')).toBeInTheDocument();
    expect(screen.getByText('القطع المتاحة')).toBeInTheDocument();

    // Owner hours stays visible even with zero entries.
    expect(screen.getByRole('heading', { name: REPORT_TITLES_AR.owner_time_capacity })).toBeInTheDocument();
    // Other 8 empty reports are hidden behind the toggle line.
    expect(screen.queryByRole('heading', { name: /الإيرادات التجارية/ })).not.toBeInTheDocument();
    expect(screen.getByText(/8 تقارير بدون نشاط/)).toBeInTheDocument();

    // Picking one report chip always shows it even if empty.
    fireEvent.click(screen.getByRole('button', { name: 'الإيرادات التجارية ومعدل العمولة' }));
    expect(screen.getByRole('heading', { name: /الإيرادات التجارية/ })).toBeInTheDocument();

    // Back to all view and reveal empty reports with the button.
    fireEvent.click(screen.getByRole('button', { name: /عرض الكل/ }));
    expect(screen.queryByRole('heading', { name: /الإيرادات التجارية/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'عرض التقارير الفارغة' }));
    expect(screen.getByRole('heading', { name: /الإيرادات التجارية/ })).toBeInTheDocument();
  });
});
