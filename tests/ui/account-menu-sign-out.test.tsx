// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { useEndSession } from '../../src/web/components/auth/use-end-session';
import { AccountMenu } from '../../src/web/components/ui/shell/AccountMenu';
import type { AuthUser } from '../../src/web/lib/api';
import { queryKeys } from '../../src/web/lib/query-keys';

const USER = { id: 'u1', aliasName: 'سارة', role: 'user', phoneVerified: true } as AuthUser;
const ENDPOINT = 'https://push.example/1';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

/** A browser whose device is subscribed to push, talking to a server that answers `status`. */
function signedInDevice(status = 200) {
  const unsubscribe = vi.fn(async () => true);
  const subscription = { endpoint: ENDPOINT, unsubscribe };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => subscription } }) },
  });
  vi.stubGlobal('PushManager', class {});
  const fetch = vi.fn(async (_path: string, _init?: RequestInit) => Response.json({ ok: status === 200 }, { status }));
  vi.stubGlobal('fetch', fetch);
  window.sessionStorage.setItem('jenin:listing-draft', '{"userId":"u1"}');
  const client = new QueryClient();
  client.setQueryData(queryKeys.me(), { user: USER });
  client.setQueryData(['cart'], { secret: true });
  const sent = () => fetch.mock.calls.map(([path, init]) => [init?.method, path, init?.body]);
  return { client, unsubscribe, sent };
}

async function signOutFromMenu(client: QueryClient) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/statement']}>
        <AccountMenu user={USER} counts={undefined} isStaff={false} />
        <Routes>
          <Route path="/" element={<p>الصفحة الرئيسية</p>} />
          <Route path="/auth" element={<p>صفحة الدخول</p>} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.keyDown(screen.getByRole('button', { name: /سارة/ }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'تسجيل الخروج' }));
}

it('signing out from the header menu leaves nothing for the next person on this device', async () => {
  const { client, unsubscribe, sent } = signedInDevice();

  await signOutFromMenu(client);

  await waitFor(() => expect(screen.getByText('الصفحة الرئيسية')).toBeInTheDocument());
  // One request ends the session and removes the server's subscription together.
  expect(sent()).toEqual([['POST', '/api/auth/logout', JSON.stringify({ pushEndpoint: ENDPOINT })]]);
  expect(unsubscribe).toHaveBeenCalled();
  expect(window.sessionStorage.getItem('jenin:listing-draft')).toBeNull();
  expect(client.getQueryData(['cart'])).toBeUndefined();
  expect(client.getQueryData(queryKeys.me())).toEqual({ user: null });
});

it.each([
  ['sign-out', false],
  ['account deletion', true],
])('a failed %s leaves this device subscribed', async (_name, removeAccount) => {
  const { client, unsubscribe, sent } = signedInDevice(500);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useEndSession(), { wrapper });

  result.current.mutate(removeAccount);

  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(sent()).toHaveLength(1);
  expect(unsubscribe).not.toHaveBeenCalled();
  expect(client.getQueryData(queryKeys.me())).toEqual({ user: USER });
});

it('a browser push failure does not block sign-out', async () => {
  const { client, sent } = signedInDevice();
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => Promise.reject(new Error('push is blocked')) },
  });

  await signOutFromMenu(client);

  await waitFor(() => expect(screen.getByText('الصفحة الرئيسية')).toBeInTheDocument());
  expect(sent()).toEqual([['POST', '/api/auth/logout', JSON.stringify({})]]);
});

it('navigates to /auth after desktop sign-out when invite-only mode is active', async () => {
  const { client } = signedInDevice();
  client.setQueryData(queryKeys.me(), { user: USER, inviteOnly: true });

  await signOutFromMenu(client);

  await waitFor(() => expect(screen.getByText('صفحة الدخول')).toBeInTheDocument());
  expect(client.getQueryData(queryKeys.me())).toEqual({ user: null, inviteOnly: true });
});
