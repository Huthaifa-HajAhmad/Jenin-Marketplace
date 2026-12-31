// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BuyerInspectionFee } from '@web/components/BuyerInspectionFee';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { OrdersPage } from '@web/pages/OrdersPage';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('does not charge the buyer for a seller mismatch or a waived fee', () => {
  const { rerender } = render(<BuyerInspectionFee inspection={{
    feePayer: 'seller', feeAgorot: 500, feeCollectionStatus: 'deducted_seller_ledger',
  }} />);
  expect(screen.getByText(/يتحمّل البائع/)).toBeTruthy();
  rerender(<BuyerInspectionFee inspection={{
    feePayer: null, feeAgorot: 500, feeCollectionStatus: 'waived',
  }} />);
  expect(screen.getByText(/إعفاء/)).toBeTruthy();
  expect(screen.queryByText(/المستحقة عليك/)).toBeNull();
});

it('shows no charge until a payer is assigned', () => {
  const { container } = render(<BuyerInspectionFee inspection={{
    feePayer: null, feeAgorot: 500, feeCollectionStatus: 'pending',
  }} />);
  expect(container.textContent).toBe('');
});

it('reports a rejected decision, refreshes history and retires expired actions', async () => {
  let expired = false;
  let reads = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/auth/me') return Response.json({ user: { id: 'buyer', phoneVerified: true } });
    if (url.endsWith('/decide')) {
      expired = true;
      return Response.json({ error: 'انتهت مهلة اتخاذ القرار' }, { status: 410 });
    }
    if (url === '/api/inspections/mine') {
      reads++;
      return Response.json({ items: [{
        id: 'one', status: 'report_ready', listingTitle: 'معطف', feeAgorot: 500, feePayer: 'requester',
        feeCollectionStatus: 'pending', decisionExpiresAt: new Date(Date.now() + (expired ? -1000 : 60000)).toISOString(),
      }] });
    }
    return Response.json({ items: [], groups: [] });
  });
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><OrdersPage /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByText('تراجع وتحرير القطعة'));
  expect((await screen.findByRole('alert')).textContent).toContain('انتهت مهلة اتخاذ القرار');
  await waitFor(() => expect(screen.queryByText('تراجع وتحرير القطعة')).toBeNull());
  expect(reads).toBeGreaterThan(1);
  expect(screen.getByText('انتهت المهلة')).toBeTruthy();
});

it('refreshes a report when its decision timer runs out without a click', async () => {
  const start = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
  let reads = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/auth/me') return Response.json({ user: { id: 'buyer', phoneVerified: true } });
    if (url === '/api/inspections/mine') {
      reads++;
      return Response.json({ items: [{
        id: 'timed', status: 'report_ready', listingTitle: 'معطف', feeAgorot: 500, feePayer: 'requester',
        feeCollectionStatus: 'pending', decisionExpiresAt: new Date(start + 60000).toISOString(),
      }] });
    }
    return Response.json({ items: [], groups: [] });
  });
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><OrdersPage /></MemoryRouter></QueryClientProvider>);
  await screen.findByText('تراجع وتحرير القطعة');
  clock.mockReturnValue(start + 61000);
  await screen.findByText('انتهت المهلة', {}, { timeout: 3000 });
  await waitFor(() => expect(reads).toBeGreaterThan(1));
  expect(screen.queryByText('تراجع وتحرير القطعة')).toBeNull();
});

it('folds cancelled orders behind a current inspection and opens a linked order', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/auth/me') return Response.json({ user: { id: 'buyer', phoneVerified: true } });
    if (url === '/api/inspections/mine') return Response.json({ items: [{
      id: 'ins_1', listingId: 'one', status: 'requested', listingTitle: 'معطف', sizeLabel: 'M',
    }, {
      id: 'ins_2', listingId: 'two', status: 'declined', listingTitle: 'فستان', sizeLabel: 'M',
      feePayer: 'requester', feeCollectionStatus: 'pending', feeAgorot: 500,
    }] });
    if (url === '/api/orders/buyer') return Response.json({ items: [{
      id: 'ord_1', checkoutGroupId: 'group', status: 'cancelled', subtotalAgorot: 2500,
      items: [{ id: 'item', titleArSnapshot: 'قميص', quantity: 1, sizeLabel: 'M' }],
    }] });
    return Response.json({ items: [] });
  });
  for (const linked of [false, true]) {
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[linked ? '/orders?orderId=ord_1' : '/orders']}><OrdersPage /></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('طلبات الفحص الحالية');
    expect(screen.getByText(/المستحقة عليك/).closest('details')).toBeNull();
    const history = (await screen.findByText(/قميص/)).closest('details');
    expect(history?.open).toBe(linked);
    view.unmount();
  }
});
