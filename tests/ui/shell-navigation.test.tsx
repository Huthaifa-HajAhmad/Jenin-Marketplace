// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { BrandMark } from '../../src/web/components/ui/BrandMark';
import { AppHeader } from '../../src/web/components/ui/shell/AppHeader';
import { BottomDock } from '../../src/web/components/ui/shell/BottomDock';
import type { AuthUser } from '../../src/web/lib/api';

const USER = {
  id: 'usr_nav', aliasName: 'سارة', area: 'جنين', role: 'member', phoneMasked: '+9705***001',
  phoneVerified: true, isAdultConfirmed: true, isApprovedMerchant: false,
  merchantApplicationStatus: 'none', shopName: null, isFlagged: false,
} as unknown as AuthUser;

function renderAt(path: string, ui: ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const drawing = (root: ParentNode) => [...root.querySelectorAll('path')].map((path) => path.getAttribute('d'));

afterEach(cleanup);

it('keeps the cart, notifications and favourites one tap away in the header on every screen size', () => {
  renderAt('/', <AppHeader user={USER} isUnavailable={false} counts={undefined} isStaff={false} />);
  const header = screen.getByRole('banner');
  for (const [name, href] of [['السلة', '/cart'], ['الإشعارات', '/notifications'], ['المفضلة', '/favorites']] as const) {
    const link = within(header).getByRole('link', { name });
    expect(link).toHaveAttribute('href', href);
    expect(link).not.toHaveClass('hidden');
  }
});

it('switches the focus outline to its light version on the olive header', () => {
  renderAt('/', <AppHeader user={null} isUnavailable={false} counts={undefined} isStaff={false} />);
  expect(screen.getByRole('banner')).toHaveAttribute('data-on-brand');
});

it('leaves the account to the dock on phones, so every phone destination is still one tap away', () => {
  renderAt('/', (
    <>
      <AppHeader user={USER} isUnavailable={false} counts={undefined} isStaff={false} />
      <BottomDock counts={undefined} isStaff={false} />
    </>
  ));
  const accountLinks = within(screen.getByRole('banner')).getAllByRole('link').filter((link) => link.getAttribute('href') === '/auth');
  expect(accountLinks).toHaveLength(1);
  expect(accountLinks[0]).toHaveClass('hidden', 'sm:inline-flex');
  expect(within(screen.getByRole('navigation', { name: 'التنقل السفلي' })).getByRole('link', { name: 'حسابي' })).toHaveAttribute('href', '/auth');
});

it('makes selling the one round action in the middle of the dock and still marks the open page', () => {
  renderAt('/sell', <BottomDock counts={undefined} isStaff={false} />);
  const links = screen.getAllByRole('link');
  expect(links.map((link) => link.getAttribute('href'))).toEqual(['/', '/orders', '/sell', '/messages', '/auth']);
  const sell = screen.getByRole('link', { name: 'أضف' });
  expect(sell).toHaveAttribute('aria-current', 'page');
  expect(links.filter((link) => link.querySelector('[data-slot="dock-action"]'))).toEqual([sell]);
});

it('draws the same olive sprig in the app and in the browser tab icon', () => {
  const { container } = render(<BrandMark />);
  const favicon = new DOMParser().parseFromString(readFileSync('public/favicon.svg', 'utf8'), 'image/svg+xml');
  expect(drawing(container)).not.toHaveLength(0);
  expect(drawing(favicon)).toEqual(drawing(container));
});
