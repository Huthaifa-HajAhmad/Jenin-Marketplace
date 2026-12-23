// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { clearPendingPhoneState, savePendingPhoneState } from '../../src/web/lib/http';
import { readReturnPath, rememberReturnPath } from '../../src/web/lib/return-path';
import { AppRoutes } from '../../src/web/App';
import { AuthPage } from '../../src/web/pages/AuthPage';

afterEach(() => {
  cleanup();
  clearPendingPhoneState();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const USER = {
  id: 'usr_1', aliasName: 'مستخدم 1380', area: 'جنين', role: 'user', phoneMasked: '+9705***380',
  phoneVerified: true, isAdultConfirmed: false, isApprovedMerchant: false,
  merchantApplicationStatus: 'none', shopName: null, isFlagged: false,
};

type Handler = (body: Record<string, unknown>) => [number, unknown];

function stubApi(routes: Record<string, Handler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const handler = routes[String(input)];
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const [status, json] = handler ? handler(body) : [200, { cart: 0, notifications: 0, messages: 0, admin: 0 }];
    return new Response(JSON.stringify(json), { status });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderAuth(path = '/auth') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/donations" element={<h1>صفحة التبرعات</h1>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('walks a new visitor from phone to code to profile to welcome, then back to where they were', async () => {
  rememberReturnPath('/donations');
  let me: unknown = null;
  const calls = stubApi({
    '/api/auth/me': () => [200, { user: me }],
    '/api/auth/request-otp': () => [200, { devCode: '123456', expiresAt: new Date(Date.now() + 60_000).toISOString() }],
    '/api/auth/verify-otp': (body) => {
      expect(body).not.toHaveProperty('area');
      expect(body).not.toHaveProperty('isAdultConfirmed');
      me = USER;
      return [200, { user: USER }];
    },
    '/api/auth/profile': (body) => {
      me = { ...USER, ...body };
      return [200, { user: me }];
    },
  });
  renderAuth();

  const phone = await screen.findByLabelText('رقم هاتفك');
  const next = screen.getByRole('button', { name: 'متابعة' });
  expect(next).toBeDisabled();
  fireEvent.change(phone, { target: { value: '0598051380' } });
  fireEvent.click(next);

  const code = await screen.findByLabelText('رمز التحقق');
  fireEvent.change(code, { target: { value: '123456' } });

  expect(await screen.findByRole('heading', { name: 'عرّفنا بك' })).toBeInTheDocument();
  const name = screen.getByLabelText('الاسم الظاهر للمشترين');
  expect(name).toHaveValue('');
  const age = screen.getByRole('checkbox', { name: /18 عاماً/ });
  expect(age).not.toBeChecked();
  const start = screen.getByRole('button', { name: 'ابدأ التسوق' });
  fireEvent.change(name, { target: { value: 'أم محمد' } });
  fireEvent.click(screen.getByRole('radio', { name: 'قباطية' }));
  expect(start).toBeDisabled();
  fireEvent.click(age);
  fireEvent.click(start);

  expect(await screen.findByRole('heading', { name: 'أهلاً أم محمد' })).toBeInTheDocument();
  const profileCall = calls.mock.calls.find(([url]) => String(url) === '/api/auth/profile');
  expect(JSON.parse(String(profileCall?.[1]?.body))).toEqual({ aliasName: 'أم محمد', area: 'قباطية', isAdultConfirmed: true });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة التسوق' }));
  expect(await screen.findByRole('heading', { name: 'صفحة التبرعات' })).toBeInTheDocument();
});

it('lets a visitor type a town that is not in the list', async () => {
  stubApi({ '/api/auth/me': () => [200, { user: USER }], '/api/auth/profile': () => [200, { user: USER }] });
  renderAuth();
  fireEvent.click(await screen.findByRole('radio', { name: 'أخرى' }));
  fireEvent.change(screen.getByLabelText('اسم البلدة'), { target: { value: 'عنزة' } });
  fireEvent.change(screen.getByLabelText('الاسم الظاهر للمشترين'), { target: { value: 'سارة' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /18 عاماً/ }));
  expect(screen.getByRole('button', { name: 'ابدأ التسوق' })).toBeEnabled();
});

it('waits for WhatsApp confirmation silently: no flicker, no internal code, no admin panel', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  savePendingPhoneState({
    phone: '0598051380', reference: 'otp_wait_1', staffWhatsapp: '970599000111', bootstrapAvailable: true,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  const calls = stubApi({
    '/api/auth/me': () => [200, { user: null }],
    '/api/auth/verify-otp': () => [409, { error: 'بانتظار تأكيد الموظف لرقم الهاتف.' }],
  });
  renderAuth();

  const open = await screen.findByRole('link', { name: 'افتح واتساب' });
  expect(open).toHaveAttribute('href', 'https://wa.me/970599000111?text=otp_wait_1');
  expect(screen.queryByText('otp_wait_1')).not.toBeInTheDocument();
  expect(screen.queryByText(/رمز التهيئة/)).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /اتصل بالمحل/ })).toHaveAttribute('href', 'tel:+970599000111');

  await act(async () => { await vi.advanceTimersByTimeAsync(7_000); });
  expect(calls.mock.calls.filter(([url]) => String(url) === '/api/auth/verify-otp').length).toBeGreaterThanOrEqual(2);
  expect(screen.queryByText(/جاري التحقق/)).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('بانتظار رسالتك');
});

it('shows the first-admin panel only on the set-up address', async () => {
  savePendingPhoneState({
    phone: '0598051380', reference: 'otp_wait_2', staffWhatsapp: '970599000111', bootstrapAvailable: true,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  stubApi({ '/api/auth/me': () => [200, { user: null }], '/api/auth/verify-otp': () => [409, { error: 'بانتظار تأكيد الموظف' }] });
  renderAuth('/auth#setup');
  expect(await screen.findByText('تأكيد دخول المشرف الأول (رمز التهيئة)')).toBeInTheDocument();
});

it('takes a returning member straight to their account, without the profile step', async () => {
  let me: unknown = null;
  stubApi({
    '/api/auth/me': () => [200, { user: me }],
    '/api/auth/request-otp': () => [200, { devCode: '654321', expiresAt: new Date(Date.now() + 60_000).toISOString() }],
    '/api/auth/verify-otp': () => {
      me = { ...USER, aliasName: 'سارة', isAdultConfirmed: true };
      return [200, { user: me }];
    },
  });
  renderAuth();
  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0599887766' } });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));
  fireEvent.change(await screen.findByLabelText('رمز التحقق'), { target: { value: '654321' } });
  await waitFor(() => expect(screen.getByRole('heading', { name: /حسابك موثّق/ })).toBeInTheDocument());
  expect(screen.queryByRole('heading', { name: 'عرّفنا بك' })).not.toBeInTheDocument();
});

it('keeps a phone number typed before the account finishes loading', async () => {
  let releaseMe: (response: Response) => void = () => undefined;
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    if (String(input) === '/api/auth/me') return new Promise<Response>((resolve) => { releaseMe = resolve; });
    return Promise.resolve(new Response('{}', { status: 200 }));
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/auth']}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0598051380' } });
  await act(async () => releaseMe(new Response(JSON.stringify({ user: null }), { status: 200 })));
  expect(screen.getByLabelText('رقم هاتفك')).toHaveValue('0598051380');
  expect(screen.queryByRole('link', { name: 'انتقل إلى محتوى الصفحة' })).not.toBeInTheDocument();
});

it('never remembers or returns to an address outside this site or inside sign-in', () => {
  for (const unsafe of ['//evil.example', '/\\evil.example', 'https://evil.example', '/auth', '/auth?x=1']) {
    window.sessionStorage.clear();
    rememberReturnPath(unsafe);
    expect(readReturnPath()).toBe('/');
    window.sessionStorage.setItem('jenin:return-path', unsafe);
    expect(readReturnPath()).toBe('/');
  }
  rememberReturnPath('/items/lst_1?size=M');
  expect(readReturnPath()).toBe('/items/lst_1?size=M');
});

it('keeps working when the browser blocks session storage', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
  expect(() => rememberReturnPath('/donations')).not.toThrow();
  expect(readReturnPath()).toBe('/');
  vi.restoreAllMocks();
});

it('sends only the six digits of a pasted, formatted code', async () => {
  let sent: unknown;
  stubApi({
    '/api/auth/me': () => [200, { user: null }],
    '/api/auth/request-otp': () => [200, { devCode: '123456', expiresAt: new Date(Date.now() + 60_000).toISOString() }],
    '/api/auth/verify-otp': (body) => { sent = body.code; return [400, { error: 'رمز غير صحيح' }]; },
  });
  renderAuth();
  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0599887766' } });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));
  fireEvent.change(await screen.findByLabelText('رمز التحقق'), { target: { value: '١٢٣ 456' } });
  await waitFor(() => expect(sent).toBe('123456'));
});

it('moves focus to each new step’s heading and offers a fresh start after a dead WhatsApp request', async () => {
  savePendingPhoneState({
    phone: '0598051380', reference: 'otp_dead', staffWhatsapp: '970599000111',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  stubApi({
    '/api/auth/me': () => [200, { user: null }],
    '/api/auth/verify-otp': () => [400, { error: 'انتهت صلاحية رمز التحقق. اطلب رمزاً جديداً.' }],
  });
  renderAuth();
  const heading = await screen.findByRole('heading', { name: 'أكّد رقمك عبر واتساب' });
  await waitFor(() => expect(heading).toHaveFocus());
  fireEvent.click(await screen.findByRole('button', { name: 'ابدأ من جديد' }, { timeout: 5000 }));
  expect(await screen.findByLabelText('رقم هاتفك')).toBeInTheDocument();
});

it('focuses the profile heading and leaves focus in the town list when "other" is chosen', async () => {
  stubApi({ '/api/auth/me': () => [200, { user: USER }] });
  renderAuth();
  const heading = await screen.findByRole('heading', { name: 'عرّفنا بك' });
  await waitFor(() => expect(heading).toHaveFocus());
  const other = screen.getByRole('radio', { name: 'أخرى' });
  other.focus();
  fireEvent.click(other);
  expect(other).toHaveFocus();
});
