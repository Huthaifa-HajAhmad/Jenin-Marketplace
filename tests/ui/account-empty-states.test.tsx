// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartCard } from '../../src/web/components/cart/CartCard';
import type { CartCheckoutState } from '../../src/web/components/cart/use-cart-checkout';
import { MessagesPage } from '../../src/web/pages/MessagesPage';
import { OrdersPage } from '../../src/web/pages/OrdersPage';

const BUYER = { id: 'usr_buyer', aliasName: 'سلمى', area: 'جنين', role: 'user', phoneVerified: true, isAdultConfirmed: true };
const EMPTY_CART = {
  groups: [], orders: [{}], inspections: [], offers: [], cart: undefined, session: { activeSession: null },
} as unknown as CartCheckoutState;

function renderScreen(element: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (
    Response.json(String(input).startsWith('/api/auth/me') ? { user: BUYER } : { items: [] })
  )));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('empty account screens', () => {
  it.each([
    ['cart', <CartCard key="cart" page={EMPTY_CART} />, 'shopping-bag', 'سلتك فارغة', ['تصفّح القطع', 'عرض طلباتي']],
    ['messages', <MessagesPage key="messages" />, 'message-circle', 'لا توجد محادثات بعد', ['تصفّح القطع']],
    ['orders', <OrdersPage key="orders" />, 'package', 'لا توجد طلبات أو عروض حالياً', ['تصفّح القطع']],
  ])('%s shows the page icon once, the reason and the next step', async (_name, element, icon, title, actions) => {
    const { container } = renderScreen(element);
    expect(await screen.findByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    for (const action of actions) expect(screen.getByRole('link', { name: action })).toBeInTheDocument();
    expect(container.querySelectorAll(`.lucide-${icon}`)).toHaveLength(1);
  });
});
