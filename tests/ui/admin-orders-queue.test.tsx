// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { AdminOrder } from '../../src/web/components/admin/OrderRow';
import { OrdersQueue } from '../../src/web/components/admin/OrdersQueue';
import type { OrderPages } from '../../src/web/components/admin/use-admin-orders';
import { queryKeys } from '../../src/web/lib/query-keys';
import { pickSelectOption } from './select-helper';

const order = (changes: Partial<AdminOrder>): AdminOrder => ({
  id: 'ord_2a07_long_id', checkoutGroupId: 'grp_1', sellerId: 'usr_s', sellerChannel: 'personal', serviceMode: 'self',
  fulfillmentMethod: 'shop_pickup', status: 'confirmed_preparing', custodyStatus: 'with_seller', paymentStatus: 'outstanding',
  subtotalAgorot: 5000, quotedDeliveryFeeAgorot: 0, deliveryFeeAgorot: 0, isDisputed: false, disputeReason: null,
  confirmByAt: '', readyByAt: '', createdAt: '2026-12-20T10:00:00.000Z',
  items: [{ id: 'i1', titleArSnapshot: 'جاكيت صوف', sizeLabel: 'M', colorAr: 'أسود', quantity: 1, unitPriceAgorot: 5000, lineTotalAgorot: 5000 }],
  buyerAlias: 'سلمى', delivery: null, collectionExpiresAt: null,
  ...changes,
});
const pages = (orders: AdminOrder[], more: Partial<OrderPages> = {}): OrderPages => ({ orders, total: orders.length, ...more });
const READY = { status: 'ready_for_handover', custodyStatus: 'at_hub' };
const DONE = { status: 'completed', custodyStatus: 'handed_over', paymentStatus: 'collected' };

function renderQueue(orders: AdminOrder[], finished: OrderPages = pages([])) {
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) });
    return Response.json({ ok: true });
  }));
  const client = new QueryClient();
  client.setQueryData(queryKeys.me(), { pilotPayments: 'cash_only' });
  const page = (items: AdminOrder[]) => (
    <QueryClientProvider client={client}>
      <MemoryRouter><OrdersQueue open={pages(items)} finished={finished} staffReceipts /></MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(page(orders));
  return { requests, update: (items: AdminOrder[]) => view.rerender(page(items)) };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('offers only the arrival step while the item is still with the seller', () => {
  renderQueue([order({})]);
  expect(screen.getByText('جاكيت صوف', { exact: false })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'وصلت القطعة إلى المحل' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'تسليم وتحصيل المبلغ' })).not.toBeInTheDocument();
});

it('says who must act when staff can do nothing yet', () => {
  renderQueue([order({ status: 'pending_seller_confirmation' })]);
  expect(screen.getByText('الخطوة التالية: ننتظر تأكيد البائع.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /وصلت القطعة|تسليم/ })).not.toBeInTheDocument();
});

it('opens the cash form on demand and records it without a paper receipt number', async () => {
  const { requests, update } = renderQueue([order(READY)]);
  expect(screen.queryByLabelText('المبلغ بالشيكل')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'تسليم وتحصيل المبلغ' }));
  // Cash is the only way to pay, and the receiver follows from the delivery method, so neither is a question.
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('المبلغ بالشيكل'), { target: { value: '50' } });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'تأكيد التسليم والتحصيل' }));
  await waitFor(() => expect(requests[0]?.body).toMatchObject({ custodian: 'shop', receiptRef: expect.stringMatching(/^cash:\S+/) }));
  const number = String(requests[0]!.body.receiptRef).slice('cash:'.length);
  update([]);
  // The order moves to the finished group, so the confirmation must stay outside its row.
  expect(await screen.findByRole('status')).toHaveTextContent(number);
});

it('folds finished orders away, but keeps a disputed one in view', () => {
  renderQueue([order({ id: 'ord_fight', ...DONE, isDisputed: true, hasBlockingDisputeCase: true })], pages([order({ id: 'ord_done', ...DONE })]));
  const finished = screen.getByText(/طلبات منتهية/).closest('details')!;
  expect(finished).not.toHaveAttribute('open');
  expect(within(finished).getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByText('متنازع عليه').closest('details')).toBeNull();
  expect(screen.getByRole('heading', { name: /الطلبات والتسليم/ })).toHaveTextContent('1');
});

it('explains a payout hold and asks once more before placing it', async () => {
  const { requests } = renderQueue([], pages([order(DONE)]));
  fireEvent.click(screen.getByRole('button', { name: 'إيقاف صرف مبلغ البائع' }));
  expect(screen.getByText(/لا يُصرف مبلغ البائع/)).toBeInTheDocument();
  expect(requests).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'تأكيد الإيقاف' }));
  await waitFor(() => expect(requests[0]?.url).toContain('/dispute-hold'));
});

it('shows staff who ordered and, for an open delivery, where to take it and whom to call', () => {
  renderQueue([order({ fulfillmentMethod: 'hub_delivery', delivery: { town: 'يعبد', landmark: 'شارع المدرسة', phone: '+970591234567' } })]);
  expect(screen.getByText('سلمى', { exact: false })).toBeInTheDocument();
  expect(screen.getByText('يعبد، شارع المدرسة')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /0591234567|970591234567/ })).toHaveAttribute('href', 'tel:+970591234567');
});

it('closes an uncollected order, and blames the buyer only after the collection time', async () => {
  const { requests, update } = renderQueue([order({ ...READY, collectionExpiresAt: '2999-01-01T00:00:00.000Z' })]);
  expect(screen.getByText(/الاستلام حتى/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'إغلاق الطلب' }));
  expect(screen.queryByRole('option', { name: 'المشتري لم يستلم الطلب' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'إغلاق الطلب' }));

  update([order({ ...READY, collectionExpiresAt: '2026-01-01T00:00:00.000Z' })]);
  expect(screen.getByText(/انتهت مهلة الاستلام/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'إغلاق الطلب' }));
  expect(requests).toHaveLength(0);
  pickSelectOption(screen.getByLabelText('سبب الإغلاق'), 'no_show');
  fireEvent.click(screen.getByRole('button', { name: 'تأكيد الإغلاق' }));
  await waitFor(() => expect(requests[0]).toMatchObject({ url: '/api/admin/orders/ord_2a07_long_id/close', body: { cause: 'no_show' } }));
});

it('counts every order, also those that are not loaded yet, and loads older ones on request', () => {
  const loadMore = vi.fn();
  renderQueue([order({})], pages([order({ id: 'ord_done', ...DONE })], { total: 73, loadMore }));
  expect(screen.getByText(/طلبات منتهية/)).toHaveTextContent('73');
  fireEvent.click(screen.getByText('عرض طلبات أقدم'));
  expect(loadMore).toHaveBeenCalledOnce();
});

it('finds an order by the copied reference including its hash', () => {
  renderQueue([order({}), order({ id: 'ord_other', buyerAlias: 'عمر' })]);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '#2a07_lon' } });
  expect(screen.getByText('سلمى')).toBeVisible();
  expect(screen.queryByText('عمر')).toBeNull();
});
