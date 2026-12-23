// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AccountMenu } from '../../src/web/components/ui/shell/AccountMenu';
import type { AuthUser } from '../../src/web/lib/api';
import { queryKeys } from '../../src/web/lib/query-keys';

const USER = { id: 'u1', aliasName: 'سارة', role: 'user', phoneVerified: true } as AuthUser;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

it('signing out from the header menu leaves nothing for the next person on this device', async () => {
  const unsubscribe = vi.fn(async () => true);
  const subscription = { endpoint: 'https://push.example/1', unsubscribe };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => subscription } }) },
  });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true })));
  window.sessionStorage.setItem('jenin:listing-draft', '{"userId":"u1"}');
  const client = new QueryClient();
  client.setQueryData(queryKeys.me(), { user: USER });
  client.setQueryData(['cart'], { secret: true });

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/statement']}>
        <AccountMenu user={USER} counts={undefined} isStaff={false} />
        <Routes>
          <Route path="/" element={<p>الصفحة الرئيسية</p>} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.keyDown(screen.getByRole('button', { name: /سارة/ }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'تسجيل الخروج' }));

  await waitFor(() => expect(screen.getByText('الصفحة الرئيسية')).toBeInTheDocument());
  expect(unsubscribe).toHaveBeenCalled();
  expect(window.sessionStorage.getItem('jenin:listing-draft')).toBeNull();
  expect(client.getQueryData(['cart'])).toBeUndefined();
  expect(client.getQueryData(queryKeys.me())).toEqual({ user: null });
});
