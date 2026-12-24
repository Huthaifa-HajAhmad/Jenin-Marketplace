// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { SellerListingRow } from '../../src/web/components/listings/mine/SellerListingRow';
import { Counts } from '../../src/web/components/reports/report-card-parts';
import { StatementTiles } from '../../src/web/components/statement/StatementSummary';
import type { SellerOwnListingDto, SellerStatementResponse } from '../../src/web/lib/api';

const show = (page: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider>);

afterEach(cleanup);

it('counts the commission of a sale that is still inside its return window', () => {
  const statement = {
    summary: {
      cutoffIso: '2026-12-23T12:00:00.000Z', grossRecordedAgorot: 5000, refundedAgorot: 0, pendingEligibilityAgorot: 4750,
      disputedHeldAgorot: 0, commissionNetAgorot: 0, inspectionDeductionsAgorot: 0, inboundDeductionsAgorot: 0, eligiblePayableAgorot: 0,
    },
    nextPayout: null,
    entries: [
      { id: 'e1', entryType: 'order_gross_collected', amountAgorot: 5000, eligibleAt: '2026-12-24T12:00:00.000Z' },
      { id: 'e2', entryType: 'platform_commission', amountAgorot: -250, eligibleAt: '2026-12-24T12:00:00.000Z' },
    ],
  } as unknown as SellerStatementResponse;
  show(<StatementTiles data={statement} />);
  expect(screen.getByText('العمولات والرسوم').parentElement).toHaveTextContent('2.50');
  expect(screen.getByText('يصبح مستحقاً بعد انتهاء مهلة الإرجاع')).toBeInTheDocument();
});

it('isolates each count, so "open / closed" reads in the order of its Arabic label', () => {
  const { container } = show(<p><Counts values={[3, 0]} /></p>);
  expect([...container.querySelectorAll('bdi')].map((number) => number.textContent)).toEqual(['3', '0']);
});

const listing = (physicalStock: number, availableStock: number) => ({
  id: 'lst_1', titleAr: 'جاكيت', listingType: 'sale', sellerChannel: 'personal', serviceMode: 'self', moderationStatus: 'active',
  priceAgorot: 5000, expectedProceedsAgorot: 4750, variants: [{ id: 'v1', sizeLabel: 'M', physicalStock, availableStock }],
}) as unknown as SellerOwnListingDto;

it('shows a sold-out listing as sold, with nothing to renew', () => {
  show(<SellerListingRow listing={listing(0, 0)} />);
  expect(screen.getByText('بيعت')).toBeInTheDocument();
  expect(screen.queryByText('منشور')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /تجديد/ })).not.toBeInTheDocument();
});

it('keeps a reserved item published until it is really sold', () => {
  show(<SellerListingRow listing={listing(1, 0)} />);
  expect(screen.getByText('منشور')).toBeInTheDocument();
});
