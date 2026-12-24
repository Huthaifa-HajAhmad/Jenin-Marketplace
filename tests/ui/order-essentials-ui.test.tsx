// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { ShopResponse } from '../../src/shared/contracts/shop';
import { AppRoutes } from '../../src/web/App';
import { markStorySeen } from '../../src/web/components/auth/story/story-seen';
import { ShopDetailsCard } from '../../src/web/components/admin/ShopDetailsCard';
import { CheckoutHoldCard } from '../../src/web/components/cart/CheckoutHoldCard';
import { OrdersCard } from '../../src/web/components/cart/OrdersCard';
import { useCheckoutSession } from '../../src/web/components/cart/use-checkout-session';
import type { OrderDto } from '../../src/web/lib/api';
import { clearCheckoutHold, registerCheckoutHold } from '../../src/web/lib/checkout-hold';

const SHOP: ShopResponse = {
  shop: { name: 'محل السوق', address: 'شارع حيفا، قرب البلدية', hours: 'السبت إلى الخميس 9–18', phone: '+970591111111', whatsapp: '+970592222222', mapUrl: null },
  contact: { phone: '+970591111111', whatsapp: '+970592222222' },
};
const NO_SHOP: ShopResponse = { shop: null, contact: { phone: null, whatsapp: '+970599999999' } };

const order = (changes: Partial<OrderDto> = {}): OrderDto => ({
  id: 'ord_2a07long', checkoutGroupId: 'grp_1', sellerId: 'usr_s', sellerChannel: 'personal', serviceMode: 'self',
  fulfillmentMethod: 'shop_pickup', status: 'pending_seller_confirmation', custodyStatus: 'with_seller', paymentStatus: 'outstanding',
  subtotalAgorot: 5000, quotedDeliveryFeeAgorot: 0, confirmByAt: '', readyByAt: '', createdAt: '2026-12-20T10:00:00.000Z',
  items: [{ id: 'i1', titleArSnapshot: 'جاكيت صوف', sizeLabel: 'M', colorAr: 'أسود', quantity: 1, unitPriceAgorot: 5000, lineTotalAgorot: 5000 }],
  ...changes,
});

/** Answers every request from a table of "METHOD path" entries and remembers what was sent. */
function serve(routes: Record<string, unknown>) {
  const sent: Array<{ key: string; body: unknown }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${String(input)}`;
    sent.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const answer = routes[key];
    if (answer instanceof Response) return answer.clone();
    return answer ? Response.json(answer) : Response.json({ user: null, items: [] });
  }));
  return sent;
}

function show(ui: React.ReactNode, route = '/cart') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const hold = (method: string | undefined, onSubmitted = vi.fn(), focusSubmit = true) => (
  <CheckoutHoldCard
    sessionId="chk_1" expiresAt="2099-01-01T00:00:00.000Z" nowMs={Date.now()} paymentNote={null} focusSubmit={focusSubmit}
    fulfillmentMethod={method} defaultTown="يعبد" onSubmitted={onSubmitted}
  />
);
const SUBMIT = { name: 'تأكيد وإرسال الطلبات' };
const ADDRESS = 'الشارع وأقرب معلم';

afterEach(() => {
  cleanup();
  clearCheckoutHold();
  vi.unstubAllGlobals();
});

it('asks where to deliver, marks the missing answer and sends the address with the order', async () => {
  const onSubmitted = vi.fn();
  const sent = serve({ 'POST /api/checkout/chk_1/submit': { checkoutGroupId: 'g', orders: [] } });
  show(hold('hub_delivery', onSubmitted));
  expect(screen.getByLabelText('المنطقة')).toHaveValue('يعبد');
  expect(screen.getByLabelText(ADDRESS)).toHaveFocus();

  fireEvent.click(screen.getByRole('button', SUBMIT));
  expect(sent).toHaveLength(0);
  expect(screen.getByLabelText(ADDRESS)).toHaveAttribute('aria-invalid', 'true');

  fireEvent.change(screen.getByLabelText(ADDRESS), { target: { value: 'شارع المدرسة، بجانب المسجد' } });
  fireEvent.change(screen.getByLabelText('رقم آخر للاتصال (اختياري)'), { target: { value: '123' } });
  fireEvent.click(screen.getByRole('button', SUBMIT));
  expect(sent).toHaveLength(0);

  fireEvent.change(screen.getByLabelText('رقم آخر للاتصال (اختياري)'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', SUBMIT));
  await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
  expect(sent[0]!.body).toEqual({ delivery: { town: 'يعبد', landmark: 'شارع المدرسة، بجانب المسجد', phone: '' } });
});

it('sends a shop pickup without asking for an address', async () => {
  const sent = serve({ 'POST /api/checkout/chk_1/submit': { checkoutGroupId: 'g', orders: [] } });
  show(hold('shop_pickup'));
  expect(screen.queryByLabelText(ADDRESS)).not.toBeInTheDocument();
  expect(screen.getByRole('button', SUBMIT)).toHaveFocus();
  fireEvent.click(screen.getByRole('button', SUBMIT));
  await waitFor(() => expect(sent).toHaveLength(1));
});

it('opens the address form when an older hold turns out to be a delivery', async () => {
  serve({
    'POST /api/checkout/chk_1/submit': Response.json({ error: 'اكتب عنوان التوصيل.', code: 'DELIVERY_DETAILS_REQUIRED' }, { status: 400 }),
  });
  show(hold(undefined, vi.fn(), false));
  fireEvent.click(screen.getByRole('button', SUBMIT));
  expect(await screen.findByLabelText(ADDRESS)).toHaveFocus();
});

it('remembers how the order is delivered when the header countdown leads back to the cart', () => {
  const saved = { checkoutSessionId: 'chk_1', expiresAt: '2099-01-01T00:00:00.000Z', fulfillmentMethod: 'hub_delivery' };
  registerCheckoutHold(saved);
  const open = (session: string) => renderHook(() => useCheckoutSession(new URLSearchParams({ session, expiresAt: saved.expiresAt }), vi.fn())).result.current.activeSession;
  expect(open('chk_1')).toEqual(saved);
  // Another hold's link must not borrow this one's delivery method.
  expect(open('chk_2')).toEqual({ checkoutSessionId: 'chk_2', expiresAt: saved.expiresAt });
});

const ordersCard = (orders: OrderDto[], onCancelled = vi.fn()) => (
  <OrdersCard orders={orders} userId="usr_b" defaultParcelFeeAgorot={2000} onChoiceSaved={vi.fn()} onCancelled={onCancelled} />
);

it('lets the buyer cancel before the item reaches the shop, after a second confirmation', async () => {
  const onCancelled = vi.fn();
  const sent = serve({ 'GET /api/shop': SHOP, 'POST /api/orders/ord_2a07long/cancel': { status: 'cancelled' } });
  show(ordersCard([order()], onCancelled));
  fireEvent.click(screen.getByRole('button', { name: 'إلغاء الطلب' }));
  expect(sent.filter((r) => r.key.startsWith('POST'))).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'نعم، ألغِ الطلب' }));
  await waitFor(() => expect(onCancelled).toHaveBeenCalled());
  expect(sent.filter((r) => r.key.startsWith('POST')).map((r) => r.key)).toEqual(['POST /api/orders/ord_2a07long/cancel']);
});

it('offers no cancel button once the item is at the shop, but still a way to ask', async () => {
  serve({ 'GET /api/shop': SHOP });
  show(ordersCard([order({ status: 'ready_for_handover', custodyStatus: 'at_hub' })]));
  const ask = await screen.findByRole('link', { name: 'اسأل المحل عن هذا الطلب' });
  expect(ask).toHaveAttribute('href', expect.stringContaining('https://wa.me/970592222222?text='));
  expect(decodeURIComponent(ask.getAttribute('href')!)).toContain('#2a07long');
  expect(screen.queryByRole('button', { name: 'إلغاء الطلب' })).not.toBeInTheDocument();
});

it('says where and when to collect a pickup order', async () => {
  serve({ 'GET /api/shop': SHOP });
  show(ordersCard([order()]));
  expect(await screen.findByText('شارع حيفا، قرب البلدية')).toBeInTheDocument();
  expect(screen.getByText('السبت إلى الخميس 9–18')).toBeInTheDocument();
});

it('does not offer separate shipping for a parcel collected from the shop', async () => {
  serve({
    'GET /api/shop': SHOP,
    'GET /api/orders/groups/grp_1': { group: { checkoutGroupId: 'grp_1', fulfillmentMethod: 'shop_pickup', status: 'delayed_buyer_choice' }, orders: [] },
  });
  show(ordersCard([order()]));
  expect(await screen.findByRole('button', { name: 'الانتظار حتى وصول القطعة' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'شحن منفصل' })).not.toBeInTheDocument();
});

it('asks for no decision about a parcel whose orders were all cancelled', async () => {
  const sent = serve({
    'GET /api/shop': SHOP,
    'GET /api/orders/groups/grp_1': { group: { checkoutGroupId: 'grp_1', fulfillmentMethod: 'hub_delivery', status: 'delayed_buyer_choice' }, orders: [] },
  });
  show(ordersCard([order({ status: 'cancelled', custodyStatus: 'cancelled' })]));
  await waitFor(() => expect(sent.map((r) => r.key)).toContain('GET /api/orders/groups/grp_1'));
  await new Promise((done) => setTimeout(done, 50));
  expect(screen.queryByText(/تجميع الطلبات/)).not.toBeInTheDocument();
});

it('reminds the admin to add the shop details and saves them', async () => {
  const sent = serve({ 'GET /api/shop': NO_SHOP, 'PUT /api/admin/shop': SHOP });
  show(<ShopDetailsCard />);
  expect(await screen.findByText('أضف العنوان وساعات الدوام ليعرف المشترون أين يستلمون.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'حفظ بيانات المحل' }));
  expect(screen.getByLabelText('العنوان')).toHaveAttribute('aria-invalid', 'true');
  expect(sent.filter((r) => r.key.startsWith('PUT'))).toHaveLength(0);

  fireEvent.change(screen.getByLabelText('اسم المحل'), { target: { value: 'محل السوق' } });
  fireEvent.change(screen.getByLabelText('العنوان'), { target: { value: 'شارع حيفا، قرب البلدية' } });
  fireEvent.change(screen.getByLabelText('ساعات الدوام'), { target: { value: 'السبت إلى الخميس 9–18' } });
  fireEvent.click(screen.getByRole('button', { name: 'حفظ بيانات المحل' }));
  expect(await screen.findByText('تم حفظ بيانات المحل.')).toBeInTheDocument();
  expect(screen.getByText('شارع حيفا، قرب البلدية')).toBeInTheDocument();
});

it('opens help to visitors who are not signed in, with the shop and both legal pages', async () => {
  serve({ 'GET /api/shop': SHOP });
  show(<AppRoutes />, '/help');
  expect(await screen.findByRole('heading', { level: 1, name: 'المساعدة' })).toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'واتساب' })).toHaveAttribute('href', 'https://wa.me/970592222222');
  const page = within(document.getElementById('page-content')!);
  expect(page.getByRole('link', { name: 'شروط الاستخدام' })).toHaveAttribute('href', '/terms');
  expect(page.getByRole('link', { name: 'سياسة الخصوصية' })).toHaveAttribute('href', '/privacy');
});

it.each([['/terms', 'شروط الاستخدام'], ['/privacy', 'سياسة الخصوصية']])('shows %s without signing in', async (route, title) => {
  serve({ 'GET /api/shop': NO_SHOP });
  show(<AppRoutes />, route);
  expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
});

it.each([['/help', 'المساعدة'], ['/terms', 'شروط الاستخدام'], ['/privacy', 'سياسة الخصوصية']])('lets a new member who has not finished signing up read %s', async (route, title) => {
  const sent = serve({ 'GET /api/shop': SHOP, 'GET /api/auth/me': { user: { id: 'usr_new', role: 'user', aliasName: '', area: '', isAdultConfirmed: false, phoneVerified: true }, profileComplete: false } });
  show(<AppRoutes />, route);
  await waitFor(() => expect(sent.map((r) => r.key)).toContain('GET /api/auth/me'));
  // Time for the account to arrive, after which an unfinished profile is normally sent to /auth.
  await new Promise((done) => setTimeout(done, 100));
  expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
});

it('links the terms before a phone number is sent, in a new tab so the typed number is kept', async () => {
  serve({});
  markStorySeen();
  show(<AppRoutes />, '/auth');
  expect(await screen.findByRole('link', { name: 'شروط الاستخدام' })).toHaveAttribute('target', '_blank');
  expect(screen.getByRole('link', { name: 'سياسة الخصوصية' })).toHaveAttribute('target', '_blank');
});
