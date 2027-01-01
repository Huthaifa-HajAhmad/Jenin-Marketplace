// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WhatsappConfirm } from '../../src/web/components/auth/onboarding/ConfirmStep';
import { markStorySeen } from '../../src/web/components/auth/story/story-seen';
import type { SignInState } from '../../src/web/components/auth/use-sign-in';
import { clearPendingPhoneState, readPendingPhoneState, savePendingPhoneState } from '../../src/web/lib/http';
import { readReturnPath, rememberReturnPath } from '../../src/web/lib/return-path';
import { AppRoutes } from '../../src/web/App';
import { AuthPage } from '../../src/web/pages/AuthPage';

// These tests are about signing in; the opening story has its own file.
beforeEach(markStorySeen);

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
          <Route path="*" element={<ReturnAddress />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function ReturnAddress() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}

it.each([
  ['/donations', 'الذهاب إلى التبرعات'],
  ['/donations/', 'الذهاب إلى التبرعات'],
  ['/items/first', 'الذهاب إلى تفاصيل القطعة'],
  ['/old-page', 'متابعة التسوق', '/'],
  ['/sell', 'أضف قطعة'],
  ['/sell?type=donation', 'أضف قطعة للتبرع'],
  ['/', 'متابعة التسوق'],
])('names and opens %s after a new visitor completes registration', async (destination, action, expected = destination) => {
  rememberReturnPath(destination);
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
  fireEvent.click(screen.getByRole('button', { name: action }));
  expect((await screen.findByRole('status')).textContent).toBe(expected);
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

it('waits for WhatsApp confirmation silently: no flicker, no internal code', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  savePendingPhoneState({
    phone: '0598051380', reference: 'otp_wait_1', staffWhatsapp: '970599000111',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  const calls = stubApi({
    '/api/auth/me': () => [200, { user: null }],
    '/api/auth/verify-otp': () => [409, { error: 'بانتظار تأكيد الموظف لرقم الهاتف.' }],
  });
  renderAuth();

  const open = await screen.findByRole('link', { name: 'افتح واتساب' });
  const message = new URL(open.getAttribute('href')!);
  expect(message.origin + message.pathname).toBe('https://wa.me/970599000111');
  // The message ends with a link that opens this exact request for staff.
  expect(message.searchParams.get('text')).toMatch(new RegExp(`\\n${window.location.origin}/admin\\?request=otp_wait_1$`));
  // Staff must read the number from WhatsApp itself, so the message never claims one.
  expect(message.searchParams.get('text')).not.toContain('599');
  expect(screen.queryByText('otp_wait_1')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /اتصل بالمحل/ })).toHaveAttribute('href', 'tel:+970599000111');

  await act(async () => { await vi.advanceTimersByTimeAsync(7_000); });
  expect(calls.mock.calls.filter(([url]) => String(url) === '/api/auth/verify-otp').length).toBeGreaterThanOrEqual(2);
  expect(screen.queryByText(/جاري التحقق/)).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('بانتظار رسالتك');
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
  const restart = await screen.findByRole('button', { name: 'ابدأ من جديد' }, { timeout: 8000 });
  expect(screen.queryByRole('link', { name: /افتح واتساب|اتصل بالمحل/ })).toBeNull();
  expect(readPendingPhoneState()).toBeNull();
  fireEvent.click(restart);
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

/** The six visible boxes, read together. */
const codeCells = () => [...document.querySelectorAll('[data-slot="code-cell"]')].map((cell) => cell.textContent);

it('shows a typed code digit by digit in six boxes, and marks them all when it is wrong', async () => {
  stubApi({
    '/api/auth/me': () => [200, { user: null }],
    '/api/auth/request-otp': () => [200, { devCode: '123456', expiresAt: new Date(Date.now() + 60_000).toISOString() }],
    '/api/auth/verify-otp': () => [400, { error: 'رمز غير صحيح' }],
  });
  renderAuth();
  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0599887766' } });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));
  const code = await screen.findByLabelText('رمز التحقق');
  fireEvent.change(code, { target: { value: '١٢ 3' } });
  expect(codeCells()).toEqual(['1', '2', '3', '', '', '']);
  expect(code).not.toHaveAttribute('aria-invalid');
  fireEvent.change(code, { target: { value: '123457' } });
  expect(await screen.findByText('رمز غير صحيح')).toBeInTheDocument();
  expect(code).toHaveAttribute('aria-invalid', 'true');
  // Typing again starts a new try, so the boxes stop being red.
  fireEvent.change(code, { target: { value: '1' } });
  expect(code).not.toHaveAttribute('aria-invalid');
});

it('confirms a complete number at once, and moves backwards when the visitor goes back to fix it', async () => {
  stubApi({
    '/api/auth/me': () => [200, { user: null }],
    '/api/auth/request-otp': () => [200, { devCode: '123456', expiresAt: new Date(Date.now() + 60_000).toISOString() }],
  });
  renderAuth();
  const phone = await screen.findByLabelText('رقم هاتفك');
  const mark = () => document.querySelector('[data-slot="number-complete"]');
  const direction = () => document.querySelector('[data-direction]')?.getAttribute('data-direction');
  fireEvent.change(phone, { target: { value: '059988' } });
  expect(mark()).not.toBeInTheDocument();
  fireEvent.change(phone, { target: { value: '0599887766' } });
  expect(mark()).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'الخطوة 1 من 3' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));
  await screen.findByLabelText('رمز التحقق');
  expect(screen.getByRole('img', { name: 'الخطوة 2 من 3' })).toBeInTheDocument();
  expect(direction()).toBe('forward');
  fireEvent.click(screen.getByRole('button', { name: 'تغيير' }));
  expect(await screen.findByLabelText('رقم هاتفك')).toHaveValue('0599887766');
  expect(screen.getByRole('img', { name: 'الخطوة 1 من 3' })).toBeInTheDocument();
  expect(direction()).toBe('back');
});

it('takes the first six digits of a longer paste, and does not send the same wrong code twice', async () => {
  const sent: unknown[] = [];
  stubApi({
    '/api/auth/me': () => [200, { user: null }],
    '/api/auth/request-otp': () => [200, { devCode: '123456', expiresAt: new Date(Date.now() + 60_000).toISOString() }],
    '/api/auth/verify-otp': (body) => { sent.push(body.code); return [400, { error: 'رمز غير صحيح' }]; },
  });
  renderAuth();
  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0599887766' } });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));
  const code = await screen.findByLabelText('رمز التحقق');
  fireEvent.change(code, { target: { value: 'الرمز 654321 صالح حتى 2026' } });
  expect(await screen.findByText('رمز غير صحيح')).toBeInTheDocument();
  fireEvent.change(code, { target: { value: '6543219' } });
  expect(code).toHaveValue('654321');
  expect(sent).toEqual(['654321']);
});

it('returns staff to the request they opened once they have signed in', async () => {
  let me: unknown = null;
  stubApi({
    '/api/auth/me': () => [200, { user: me }],
    '/api/auth/request-otp': () => [200, { devCode: '654321', expiresAt: new Date(Date.now() + 60_000).toISOString() }],
    '/api/auth/verify-otp': () => {
      me = { ...USER, role: 'admin', isAdultConfirmed: true };
      return [200, { user: me }];
    },
  });
  const Address = () => { const { pathname, search } = useLocation(); return <output data-testid="address">{pathname + search}</output>; };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/admin?request=otp_1']}><Address /><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText(/لفريق الإدارة فقط/);
  fireEvent.click(within(screen.getByRole('main')).getByRole('link', { name: 'دخول' }));
  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0599887766' } });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));
  fireEvent.change(await screen.findByLabelText('رمز التحقق'), { target: { value: '654321' } });
  await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('/admin?request=otp_1'));
});

it('offers sign-out on ProfileStep and rejects literal أخرى as the town name', async () => {
  let me: unknown = USER;
  const calls = stubApi({
    '/api/auth/me': () => [200, { user: me }],
    '/api/auth/logout': () => { me = null; return [200, { ok: true }]; },
  });
  renderAuth();
  fireEvent.change(await screen.findByLabelText('الاسم الظاهر للمشترين'), { target: { value: 'سارة' } });
  fireEvent.click(screen.getByRole('radio', { name: 'أخرى' }));
  fireEvent.change(screen.getByLabelText('اسم البلدة'), { target: { value: 'أخرى' } });
  expect(screen.getByText('اكتب اسم بلدتك الفعلي.')).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox', { name: /18 عاماً/ }));
  expect(screen.getByRole('button', { name: 'ابدأ التسوق' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'تسجيل الخروج' }));
  expect(await screen.findByLabelText('رقم هاتفك')).toBeInTheDocument();
  expect(calls.mock.calls.some(([url]) => String(url) === '/api/auth/logout')).toBe(true);
});

it('shows a non-expiry heading on HTTP 403 wrong-browser errors', async () => {
  savePendingPhoneState({
    phone: '0598051380', reference: 'otp_wrong_browser', staffWhatsapp: '970599000111',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  stubApi({
    '/api/auth/me': () => [200, { user: null }],
    '/api/auth/verify-otp': () => [403, { error: 'ارجع للمتصفح الذي طلب التحقق.' }],
  });
  renderAuth();
  expect(await screen.findByRole('heading', { name: 'تعذّر إكمال الطلب' }, { timeout: 8000 })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'انتهى طلب الدخول' })).not.toBeInTheDocument();
  expect(screen.getByText('ارجع للمتصفح الذي طلب التحقق.')).toBeVisible();
});

it('shows admin-approval guidance without a self-WhatsApp link for unpassworded admins', () => {
  const stub = {
    phone: '0599000111',
    changeNumber: vi.fn(),
    autoPollStopped: false,
    terminalKind: null,
    visibleVerifyError: undefined,
    retryCheck: vi.fn(),
    verify: { isPending: false },
  } as unknown as SignInState;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/auth']}>
        <WhatsappConfirm s={stub} otp={{ reference: 'otp_adm', staffWhatsapp: '970599000111', adminApprovalRequired: true }} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByRole('heading', { name: 'بانتظار تأكيد مدير' })).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('بانتظار تأكيد المدير');
  expect(screen.queryByText('بانتظار رسالتك')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /واتساب|اتصل/ })).not.toBeInTheDocument();

  cleanup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/auth']}>
        <WhatsappConfirm s={stub} otp={{ reference: 'otp_adm', staffWhatsapp: '970599999888', adminApprovalRequired: true }} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByRole('link', { name: /إرسال رابط الطلب للمدير عبر واتساب/ })).toBeVisible();
});
