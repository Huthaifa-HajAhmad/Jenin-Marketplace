// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FavoritesPage } from '../../src/web/pages/FavoritesPage';

const BUYER = { id: 'usr_buyer', aliasName: 'سلمى', area: 'جنين', role: 'user', phoneVerified: true, isAdultConfirmed: true };

function renderPage(user: typeof BUYER | null) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (
    Response.json(String(input).startsWith('/api/auth/me') ? { user } : { items: [] })
  )));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/favorites']}><FavoritesPage /></MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('FavoritesPage without saved items', () => {
  it.each([
    ['a member', BUYER, 'لا توجد قطع محفوظة', 'تصفّح القطع'],
    ['a visitor', null, 'سجّل الدخول لحفظ القطع', 'سجّل الدخول للمتابعة'],
  ])('shows %s one heart, the reason and the next step', async (_who, user, title, action) => {
    const { container } = renderPage(user);
    expect(await screen.findByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: action })).toBeInTheDocument();
    expect(container.querySelectorAll('.lucide-heart')).toHaveLength(1);
  });
});
