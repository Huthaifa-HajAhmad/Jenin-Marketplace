// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';

function stubApi() {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: null });
    if (url.startsWith('/api/listings?')) return Response.json({ total: 0, items: [] });
    return Response.json({}, { status: 404 });
  }));
}

function renderAt(route: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('filter button and admin guard', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('names how many filters are on instead of reading a bare number', async () => {
    stubApi();
    renderAt('/');
    fireEvent.click(await screen.findByRole('button', { name: 'تصفية' }));
    const panel = await screen.findByRole('dialog', { name: 'تصفية' });
    fireEvent.click(within(panel).getByRole('switch', { name: 'منتج مفحوص فقط' }));
    fireEvent.click(within(panel).getByRole('button', { name: /عرض النتائج/ }));

    expect(await screen.findByRole('button', { name: /^تصفية\s*، 1 مفعّلة$/ })).toBeInTheDocument();
  });

  it('tells signed-out visitors the admin page is for staff and offers sign-in', async () => {
    stubApi();
    renderAt('/admin');
    expect(await screen.findByRole('heading', { level: 1, name: 'لوحة الإدارة' })).toBeInTheDocument();
    expect(screen.getByText('هذه الصفحة لفريق الإدارة فقط')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'دخول' })).toHaveAttribute('href', '/auth?return');
  });
});
