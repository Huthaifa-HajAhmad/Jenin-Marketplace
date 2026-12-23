// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountHub } from '../../src/web/components/auth/AccountHub';
import { Layout } from '../../src/web/components/Layout';
import { MerchantApplicationCard } from '../../src/web/components/listings/mine/MerchantApplicationCard';
import type { AuthUser } from '../../src/web/lib/api';

const makeClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

const USER: AuthUser = {
  id: 'usr_1',
  aliasName: 'أم محمد',
  area: 'قباطية',
  role: 'user',
  phoneMasked: '+9705***123',
  phoneVerified: true,
  isAdultConfirmed: true,
  isApprovedMerchant: false,
  merchantApplicationStatus: 'none',
  shopName: null,
  isFlagged: false,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AccountHub and Layout deduplication', () => {
  it('hides AccountRail on mobile on /auth while keeping it on other account pages and marking duplicates lg:hidden', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/auth/me')) {
          return Response.json({ user: USER });
        }
        if (url.startsWith('/api/nav-counts')) {
          return Response.json({ unreadNotifications: 3, cartItems: 0, unreadMessages: 2, admin: null });
        }
        return Response.json({});
      }),
    );

    const { unmount } = render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter initialEntries={['/auth']}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/auth" element={<AccountHub user={USER} />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const rail = await screen.findByRole('navigation', { name: 'خدمات الحساب' });
    expect(rail.className.split(/\s+/)).toContain('hidden');
    expect(rail.className.split(/\s+/)).toContain('lg:flex');

    const cardNav = screen.getByRole('navigation', { name: 'خدمات حسابي' });
    const sellItem = cardNav.querySelector('a[href="/sell"]')?.closest('li');
    const mineItem = cardNav.querySelector('a[href="/my-listings"]')?.closest('li');
    const statementItem = cardNav.querySelector('a[href="/statement"]')?.closest('li');
    const notifLink = cardNav.querySelector('a[href="/notifications"]');
    expect(sellItem?.className).not.toContain('lg:hidden');
    expect(mineItem?.className).not.toContain('lg:hidden');
    expect(statementItem?.className).toContain('lg:hidden');
    expect(notifLink).toHaveTextContent('3');
    unmount();

    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter initialEntries={['/notifications']}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/notifications" element={<div>الإشعارات</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const otherRail = await screen.findByRole('navigation', { name: 'خدمات الحساب' });
    expect(otherRail.className.split(/\s+/)).not.toContain('hidden');
    expect(otherRail.className.split(/\s+/)).toContain('flex');
  });
});

describe('MerchantApplicationCard progressive disclosure', () => {
  it('starts collapsed, moves focus to the first field, uses user town, and renders a multi-line proof field', async () => {
    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter>
          <MerchantApplicationCard user={USER} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('heading', { name: 'هل تملك محلاً في جنين؟' })).toBeInTheDocument();
    const toggle = screen.getByRole('button', { expanded: false });
    expect(screen.queryByLabelText('اسم المحل بالمنصة')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    const shopInput = screen.getByLabelText('اسم المحل بالمنصة');
    await waitFor(() => expect(shopInput).toHaveFocus());
    expect(screen.getByLabelText('عنوان / منطقة المحل')).toHaveValue('قباطية');
    expect(screen.getByLabelText('وصف المحل أو إثبات النشاط').tagName).toBe('TEXTAREA');
  });

  it('keeps the pending application status visible without the collapsed form button', () => {
    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter>
          <MerchantApplicationCard user={{ ...USER, merchantApplicationStatus: 'pending', shopName: 'بوتيك النور' }} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('طلب توثيق محلك (بوتيك النور) قيد المراجعة.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
