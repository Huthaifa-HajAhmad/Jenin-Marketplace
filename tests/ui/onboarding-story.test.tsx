// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { StrictMode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';
import { markStorySeen } from '../../src/web/components/auth/story/story-seen';
import {
  readPendingGoogleState,
  saveGoogleLinkOutcome,
  savePendingGoogleState,
  savePendingPhoneState,
} from '../../src/web/lib/http';

const MEMBER = {
  id: 'usr_1', aliasName: 'سلمى', area: 'جنين', role: 'user', phoneMasked: '+9705***222', phoneVerified: true,
  isAdultConfirmed: true, isApprovedMerchant: false, merchantApplicationStatus: 'none', shopName: null, isFlagged: false,
};
const FIRST = 'أم محمد تبيع فستاناً لبسته مرة واحدة';
const SECOND = 'أبو خليل يخفّض جاكيتات الموسم الماضي';

function openAuth(
  path = '/auth',
  user: (typeof MEMBER & { googleLinked?: boolean; accountVerified?: boolean }) | null = null,
  googleClientId?: string,
  extra?: {
    inviteOnly?: boolean;
    googleResponse?: unknown;
    googleComplete?: () => Response;
  },
) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/auth/google/complete' && init?.method === 'POST') {
      if (extra?.googleComplete) return extra.googleComplete();
      return Response.json({
        user: { ...MEMBER, aliasName: 'سارة', phoneVerified: false, googleLinked: true, accountVerified: true },
        googleClientId,
      });
    }
    if (url === '/api/auth/google' && init?.method !== 'DELETE') {
      return Response.json(extra?.googleResponse ?? { user: { ...MEMBER, googleLinked: true }, googleClientId });
    }
    if (url === '/api/auth/google/link' && init?.method === 'DELETE') return Response.json({ linked: false });
    if (url === '/api/auth/google/pending') return Response.json({ ok: true });
    if (url.startsWith('/api/auth/me')) {
      return Response.json({ user, googleClientId, ...(extra?.inviteOnly ? { inviteOnly: true } : {}) });
    }
    return Response.json({ items: [] });
  }));
  render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  document.querySelectorAll('script[src*="accounts.google.com"]').forEach(script => script.remove());
  window.location.hash = '';
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('introduces the market before offering four optional scenes', async () => {
  openAuth('/auth', null, undefined, { inviteOnly: true });
  expect(await screen.findByRole('heading', { name: 'بيع، اشتري، وتبرّع' }, { timeout: 5000 })).toBeVisible();
  expect(await screen.findByText(/الدعوة/)).toBeVisible();
  expect(screen.queryByRole('link', { name: 'رجوع للتصفح' })).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: FIRST })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'كيف يعمل السوق؟' }));
  expect(screen.getByRole('heading', { name: FIRST })).toHaveFocus();
  expect(screen.queryByRole('button', { name: 'المشهد السابق' })).not.toBeInTheDocument();
  press('التالي');
  expect(screen.getByRole('heading', { name: SECOND })).toHaveFocus();
  expect(screen.getByRole('img', { name: 'الخطوة 2 من 4' })).toBeInTheDocument();
  press('المشهد السابق');
  expect(screen.getByRole('heading', { name: FIRST })).toBeInTheDocument();
  for (let i = 0; i < 3; i++) press('التالي');
  press('ابدأ');
  expect(screen.getByLabelText('رقم هاتفك')).toBeInTheDocument();
});

it('can be skipped at once, and does not come back on the next visit', async () => {
  openAuth();
  fireEvent.click(await screen.findByRole('button', { name: 'المتابعة برقم الهاتف' }));
  expect(screen.getByLabelText('رقم هاتفك')).toBeInTheDocument();
  cleanup();
  openAuth();
  expect(await screen.findByLabelText('رقم هاتفك')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: FIRST })).not.toBeInTheDocument();
});

it('can be replayed from the phone step without losing a typed number', async () => {
  openAuth();
  fireEvent.click(await screen.findByRole('button', { name: 'المتابعة برقم الهاتف' }));
  fireEvent.change(screen.getByLabelText('رقم هاتفك'), { target: { value: '0591234567' } });
  press('كيف يعمل السوق؟');
  expect(screen.getByRole('heading', { name: FIRST })).toBeInTheDocument();
  press('تخطٍّ');
  expect(screen.getByLabelText('رقم هاتفك')).toHaveValue('0591234567');
});

it('never stands between a visitor and a sign-in that has already started', async () => {
  savePendingPhoneState({ phone: '0591234567', expiresAt: new Date(Date.now() + 60000).toISOString(), reference: 'ref', staffWhatsapp: '970591111111' });
  openAuth();
  expect(await screen.findByRole('link', { name: /افتح واتساب/ })).toBeInTheDocument();
  // Changing the number returns to the phone step, not to a story that was never opened.
  press('تغيير');
  expect(screen.getByLabelText('رقم هاتفك')).toBeInTheDocument();
});

it('preserves an invitation through the optional tour', async () => {
  window.location.hash = '#invite=invite_abc';
  openAuth('/auth#invite=invite_abc');
  expect(await screen.findByText(/وصلنا رابط الدعوة/)).toBeVisible();
  fireEvent.click(await screen.findByRole('button', { name: 'كيف يعمل السوق؟' }));
  press('تخطٍّ');
  fireEvent.change(screen.getByLabelText('رقم هاتفك'), { target: { value: '0591234567' } });
  press('متابعة');
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/auth/request-otp', expect.objectContaining({
    headers: expect.objectContaining({ 'X-Invitation': 'invite_abc' }),
  })));
});

it('does not block sign-in when the browser refuses to store anything', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
  openAuth();
  fireEvent.click(await screen.findByRole('button', { name: 'المتابعة برقم الهاتف' }));
  expect(screen.getByLabelText('رقم هاتفك')).toBeInTheDocument();
});

it('is not shown after signing out to someone who was already a member', async () => {
  openAuth('/auth', MEMBER);
  await screen.findByRole('heading', { name: 'حسابك موثّق وجاهز' });
  cleanup();
  openAuth();
  expect(await screen.findByLabelText('رقم هاتفك')).toBeInTheDocument();
});

/** A finger that moves across the picture. This test browser's own pointer events carry no position. */
function swipe(pictureName: RegExp, from: number, to: number, { down = 0, button = 0, isPrimary = true } = {}) {
  const picture = screen.getByRole('img', { name: pictureName });
  const pointer = (type: string, clientX: number, clientY: number) =>
    Object.assign(new MouseEvent(type, { bubbles: true, clientX, clientY, button }), { isPrimary });
  fireEvent(picture, pointer('pointerdown', from, 0));
  fireEvent(picture, pointer('pointerup', to, down));
}

it('turns with a swipe, the way Arabic pages turn', async () => {
  openAuth();
  fireEvent.click(await screen.findByRole('button', { name: 'كيف يعمل السوق؟' }));
  // Mostly downwards, with the right mouse button, or with a second finger: none of these turns the page.
  swipe(/أم محمد تصوّر/, 100, 220, { down: 200 });
  swipe(/أم محمد تصوّر/, 100, 220, { button: 2 });
  swipe(/أم محمد تصوّر/, 100, 220, { isPrimary: false });
  // A second finger that lifts far away does not count as the end of the first finger's swipe.
  const picture = screen.getByRole('img', { name: /أم محمد تصوّر/ });
  const finger = (type: string, clientX: number, isPrimary: boolean) =>
    fireEvent(picture, Object.assign(new MouseEvent(type, { bubbles: true, clientX }), { isPrimary }));
  finger('pointerdown', 100, true);
  finger('pointerup', 300, false);
  finger('pointerup', 100, true);
  expect(screen.getByRole('heading', { name: FIRST })).toBeInTheDocument();
  swipe(/أم محمد تصوّر/, 100, 220);
  expect(screen.getByRole('heading', { name: SECOND })).toBeInTheDocument();
  swipe(/أبو خليل/, 220, 100);
  expect(screen.getByRole('heading', { name: FIRST })).toBeInTheDocument();
});

it('removes both contact links on expiry and discards the request on reload', async () => {
  savePendingPhoneState({ phone: '0591234567', expiresAt: new Date(Date.now() + 600).toISOString(), reference: 'ref', staffWhatsapp: '970591111111' });
  openAuth();
  await screen.findByRole('link', { name: /افتح واتساب/ });
  await screen.findByText('ابدأ من جديد', {}, { timeout: 2500 });
  expect(screen.queryByRole('link', { name: /افتح واتساب|اتصل بالمحل/ })).toBeNull();
  cleanup();
  openAuth();
  expect(await screen.findByText('المتابعة برقم الهاتف')).toBeVisible();
});

it('only loads Google when configured and keeps phone sign-in available', async () => {
  const script = () => document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
  openAuth();
  await screen.findByText('المتابعة برقم الهاتف');
  expect(script()).toBeNull();
  cleanup();
  openAuth('/auth', null, 'pilot.apps.googleusercontent.com');
  await waitFor(() => expect(script()).not.toBeNull());
  fireEvent.load(script()!);
  expect(script()).toBeNull();
  expect(await screen.findByText(/تعذّر تحميل Google/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'المتابعة برقم الهاتف' })).toBeEnabled();
});

it('opens a linked account when Google returns a credential', async () => {
  const initialize = vi.fn();
  const renderButton = vi.fn();
  vi.stubGlobal('google', { accounts: { id: { initialize, renderButton } } });
  openAuth('/auth', null, 'pilot.apps.googleusercontent.com');
  await waitFor(() => expect(document.querySelector('script[src*="accounts.google.com"]')).toBeTruthy(), { timeout: 5000 });
  document.querySelectorAll('script[src*="accounts.google.com"]').forEach(script => fireEvent.load(script));
  await waitFor(() => expect(renderButton).toHaveBeenCalled());
  initialize.mock.calls[0]![0].callback({ credential: 'signed-token' });
  await screen.findByRole('heading', { name: 'حسابك موثّق وجاهز' });
  fireEvent.click(screen.getByText('الأمان وإعدادات الحساب'));
  expect(await screen.findByText('حساب Google مرتبط.')).toBeVisible();
  expect(fetch).toHaveBeenCalledWith('/api/auth/google', expect.objectContaining({
    body: JSON.stringify({ credential: 'signed-token' }),
  }));
});

it('moves smoothly to phone input with a calm notice when Google needs linking, and allows cancelling', async () => {
  const initialize = vi.fn();
  const renderButton = vi.fn();
  vi.stubGlobal('google', { accounts: { id: { initialize, renderButton } } });
  openAuth('/auth', null, 'pilot.apps.googleusercontent.com', {
    googleResponse: { pendingLink: true, googleLabel: 'huthaifa@gmail.com', expiresAt: new Date(Date.now() + 600_000).toISOString() },
  });
  await waitFor(() => expect(document.querySelector('script[src*="accounts.google.com"]')).toBeTruthy(), { timeout: 5000 });
  document.querySelectorAll('script[src*="accounts.google.com"]').forEach(script => fireEvent.load(script));
  await waitFor(() => expect(renderButton).toHaveBeenCalled());
  initialize.mock.calls[0]![0].callback({ credential: 'unlinked-token' });

  expect(await screen.findByLabelText('رقم هاتفك')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByText('تم التحقق من حساب Google')).toBeVisible();
  expect(screen.getByText('huthaifa@gmail.com')).toBeVisible();

  press('إلغاء');
  await waitFor(() => expect(screen.queryByText('تم التحقق من حساب Google')).not.toBeInTheDocument());
  expect(fetch).toHaveBeenCalledWith('/api/auth/google/pending', expect.objectContaining({ method: 'DELETE' }));
});

it('hides the close link to browsing when invite-only mode is active', async () => {
  openAuth('/auth', null, undefined, { inviteOnly: true });
  fireEvent.click(await screen.findByRole('button', { name: 'المتابعة برقم الهاتف' }));
  await screen.findByLabelText('رقم هاتفك');
  expect(screen.queryByRole('link', { name: 'رجوع للتصفح' })).not.toBeInTheDocument();
});

it('shows Google link outcome notices under StrictMode and supports two-tap unlink', async () => {
  saveGoogleLinkOutcome('linked');
  openAuth('/auth', { ...MEMBER, googleLinked: true } as typeof MEMBER, 'pilot.apps.googleusercontent.com');
  expect(await screen.findByText('تم ربط حساب Google بحسابك تلقائياً.')).toBeVisible();
  fireEvent.click(screen.getByText('الأمان وإعدادات الحساب'));
  expect(screen.getByText('حساب Google مرتبط.')).toBeVisible();

  press('فك الربط');
  press('تأكيد فك الربط');
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/auth/google/link', expect.objectContaining({ method: 'DELETE' })));
  await waitFor(() => expect(screen.queryByText('حساب Google مرتبط.')).not.toBeInTheDocument());
  window.sessionStorage.clear();
});

it('puts Google first on MarketIntro when configured, shows legal links, and keeps returning guests there', async () => {
  markStorySeen();
  openAuth('/auth', null, 'pilot.apps.googleusercontent.com');
  const googleHeading = await screen.findByText('الدخول بحساب Google');
  const phoneButton = screen.getByRole('button', { name: 'المتابعة برقم الهاتف' });
  expect(googleHeading.compareDocumentPosition(phoneButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('link', { name: 'شروط الاستخدام' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'سياسة الخصوصية' })).toBeInTheDocument();
});

it('completes a new Google signup in one profile screen without WhatsApp verification', async () => {
  const initialize = vi.fn();
  const renderButton = vi.fn();
  vi.stubGlobal('google', { accounts: { id: { initialize, renderButton } } });
  openAuth('/auth', null, 'pilot.apps.googleusercontent.com', {
    googleResponse: {
      pendingLink: true,
      pendingMode: 'signup',
      googleLabel: 'sara@gmail.com',
      suggestedName: 'سارة',
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    },
  });
  await waitFor(() => expect(document.querySelector('script[src*="accounts.google.com"]')).toBeTruthy(), { timeout: 5000 });
  document.querySelectorAll('script[src*="accounts.google.com"]').forEach(script => fireEvent.load(script));
  await waitFor(() => expect(renderButton).toHaveBeenCalled());
  initialize.mock.calls[0]![0].callback({ credential: 'signup-token' });

  const nameInput = await screen.findByLabelText('الاسم الظاهر للمشترين');
  expect(nameInput).toHaveValue('سارة');
  fireEvent.change(screen.getByLabelText('رقم الهاتف'), { target: { value: '0591234567' } });
  fireEvent.click(screen.getByLabelText('جنين'));
  fireEvent.click(screen.getByLabelText('عمري 18 عاماً أو أكثر'));
  press('ابدأ التسوق');

  expect(await screen.findByRole('heading', { name: 'أهلاً سارة' })).toBeVisible();
  expect(fetch).toHaveBeenCalledWith('/api/auth/google/complete', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ aliasName: 'سارة', area: 'جنين', phone: '0591234567', isAdultConfirmed: true }),
  }));
});

it('guides a phone collision on Google signup to PhoneStep with phone pre-filled and pending banner intact', async () => {
  const initialize = vi.fn();
  const renderButton = vi.fn();
  vi.stubGlobal('google', { accounts: { id: { initialize, renderButton } } });
  openAuth('/auth', null, 'pilot.apps.googleusercontent.com', {
    googleResponse: {
      pendingLink: true,
      pendingMode: 'signup',
      googleLabel: 'rami@gmail.com',
      suggestedName: 'رامي',
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    },
    googleComplete: () => Response.json(
      { error: 'هذا الرقم مسجّل مسبقاً.', code: 'PHONE_ALREADY_REGISTERED' },
      { status: 409 },
    ),
  });
  await waitFor(() => expect(document.querySelector('script[src*="accounts.google.com"]')).toBeTruthy(), { timeout: 5000 });
  document.querySelectorAll('script[src*="accounts.google.com"]').forEach(script => fireEvent.load(script));
  await waitFor(() => expect(renderButton).toHaveBeenCalled());
  initialize.mock.calls[0]![0].callback({ credential: 'collision-token' });

  await screen.findByLabelText('الاسم الظاهر للمشترين');
  fireEvent.change(screen.getByLabelText('رقم الهاتف'), { target: { value: '0594445566' } });
  fireEvent.click(screen.getByLabelText('جنين'));
  fireEvent.click(screen.getByLabelText('عمري 18 عاماً أو أكثر'));
  press('ابدأ التسوق');

  expect(await screen.findByText(/هذا الرقم مسجّل مسبقاً/)).toBeVisible();
  press('المتابعة برقم الهاتف لربط الحساب');
  expect(await screen.findByLabelText('رقم هاتفك')).toHaveValue('0594445566');
  expect(screen.getByText('تم التحقق من حساب Google')).toBeVisible();
});

it('labels Google-only phone honestly, offers in-account verification, and hides unlink in AccountHub', async () => {
  openAuth(
    '/auth',
    { ...MEMBER, phoneVerified: false, googleLinked: true, accountVerified: true },
    'pilot.apps.googleusercontent.com',
  );
  await screen.findByRole('heading', { name: 'حسابك موثّق وجاهز' });
  expect(screen.getByText('رقم الهاتف')).toBeVisible();
  expect(screen.queryByText('رقم الهاتف الموثّق')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'فك الربط' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'تأكيد رقم الهاتف' })).toBeVisible();
  expect(screen.queryByText(/سجّل الدخول مرة واحدة/)).not.toBeInTheDocument();
});

it('shows open registration copy and a close button on MarketIntro when inviteOnly is false, and returns from StoryFlow to Google entry', async () => {
  openAuth('/auth', null, 'pilot.apps.googleusercontent.com', { inviteOnly: false });
  expect(await screen.findByRole('heading', { name: 'بيع، اشتري، وتبرّع' })).toBeVisible();
  expect(screen.queryByText(/افتح رابط الدعوة للتسجيل/)).not.toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'رجوع للتصفح' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'المساعدة' })).toHaveAttribute('href', '/help');
  press('كيف يعمل السوق؟');
  expect(screen.getByRole('heading', { name: FIRST })).toBeVisible();
  press('تخطٍّ');
  expect(await screen.findByText('الدخول بحساب Google')).toBeVisible();
});

it('keeps submit active on GoogleProfileStep and focuses the first missing field with inline errors', async () => {
  savePendingGoogleState({
    label: 'sara@gmail.com',
    suggestedName: '',
    mode: 'signup',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) {
      return Response.json({
        user: null,
        googleClientId: 'pilot.apps.googleusercontent.com',
        pendingGoogle: {
          label: 'sara@gmail.com',
          suggestedName: '',
          mode: 'signup',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        },
      });
    }
    return Response.json({ items: [] });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/auth']}><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
  const submit = await screen.findByRole('button', { name: 'ابدأ التسوق' });
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  const nameInput = screen.getByLabelText('الاسم الظاهر للمشترين');
  expect(nameInput).toHaveAttribute('aria-invalid', 'true');
  await waitFor(() => expect(nameInput).toHaveFocus());
  expect(screen.getByLabelText('رقم الهاتف')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByLabelText('عمري 18 عاماً أو أكثر')).toHaveAttribute('aria-invalid', 'true');
});

it('redirects returning members back to the saved return path from /auth?return', async () => {
  window.sessionStorage.setItem('jenin:return-path', '/items/lst_123');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: MEMBER });
    if (url.startsWith('/api/listings/lst_123')) return Response.json({ error: 'not found' }, { status: 404 });
    return Response.json({ items: [] });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/auth?return']}><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('not found')).toBeVisible();
});

it('renders invite-only sign-in prompt when a shared product link returns 403', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/auth/me')) return Response.json({ user: null, inviteOnly: true });
    if (url.startsWith('/api/listings/lst_shared')) return Response.json({ error: 'الدخول بدعوة فقط.' }, { status: 403 });
    return Response.json({ items: [] });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/items/lst_shared']}><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('heading', { name: 'الدخول بدعوة للمشتركين' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'سجّل الدخول للمتابعة' })).toHaveAttribute('href', '/auth?return');
});

it('clears a 409 phone collision error when editing the phone and lets GoogleProfileStep retry', async () => {
  const initialize = vi.fn();
  const renderButton = vi.fn();
  vi.stubGlobal('google', { accounts: { id: { initialize, renderButton } } });
  let attempts = 0;
  openAuth('/auth', null, 'pilot.apps.googleusercontent.com', {
    googleResponse: {
      pendingLink: true,
      pendingMode: 'signup',
      googleLabel: 'rami@gmail.com',
      suggestedName: 'رامي',
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    },
    googleComplete: () => {
      attempts += 1;
      if (attempts === 1) {
        return Response.json(
          { error: 'هذا الرقم مسجّل مسبقاً.', code: 'PHONE_ALREADY_REGISTERED' },
          { status: 409 },
        );
      }
      return Response.json({
        user: { ...MEMBER, aliasName: 'رامي', phoneVerified: false, googleLinked: true, accountVerified: true },
        googleClientId: 'pilot.apps.googleusercontent.com',
      });
    },
  });
  await waitFor(() => expect(document.querySelector('script[src*="accounts.google.com"]')).toBeTruthy(), { timeout: 5000 });
  document.querySelectorAll('script[src*="accounts.google.com"]').forEach(script => fireEvent.load(script));
  await waitFor(() => expect(renderButton).toHaveBeenCalled());
  initialize.mock.calls[0]![0].callback({ credential: 'retry-token' });

  const phoneInput = await screen.findByLabelText('رقم الهاتف');
  fireEvent.change(phoneInput, { target: { value: '0594445566' } });
  fireEvent.click(screen.getByLabelText('جنين'));
  fireEvent.click(screen.getByLabelText('عمري 18 عاماً أو أكثر'));
  press('ابدأ التسوق');

  expect(await screen.findByText(/هذا الرقم مسجّل مسبقاً/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'المتابعة برقم الهاتف لربط الحساب' })).toBeVisible();

  fireEvent.change(phoneInput, { target: { value: '0594445599' } });
  expect(screen.queryByText(/هذا الرقم مسجّل مسبقاً/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'المتابعة برقم الهاتف لربط الحساب' })).not.toBeInTheDocument();

  press('ابدأ التسوق');
  expect(await screen.findByRole('heading', { name: 'أهلاً رامي' })).toBeVisible();
});

it('clears stale pendingGoogle state and offers restart on 401/409 session errors in GoogleProfileStep', async () => {
  const initialize = vi.fn();
  const renderButton = vi.fn();
  vi.stubGlobal('google', { accounts: { id: { initialize, renderButton } } });
  openAuth('/auth', null, 'pilot.apps.googleusercontent.com', {
    googleResponse: {
      pendingLink: true,
      pendingMode: 'signup',
      googleLabel: 'exp@gmail.com',
      suggestedName: 'نور',
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    },
    googleComplete: () => Response.json(
      { error: 'انتهت جلسة التسجيل بحساب Google. حاول من جديد.' },
      { status: 401 },
    ),
  });
  await waitFor(() => expect(document.querySelector('script[src*="accounts.google.com"]')).toBeTruthy(), { timeout: 5000 });
  document.querySelectorAll('script[src*="accounts.google.com"]').forEach(script => fireEvent.load(script));
  await waitFor(() => expect(renderButton).toHaveBeenCalled());
  initialize.mock.calls[0]![0].callback({ credential: 'expired-token' });

  fireEvent.change(await screen.findByLabelText('رقم الهاتف'), { target: { value: '0591234567' } });
  fireEvent.click(screen.getByLabelText('جنين'));
  fireEvent.click(screen.getByLabelText('عمري 18 عاماً أو أكثر'));
  press('ابدأ التسوق');

  expect(await screen.findByText(/انتهت جلسة التسجيل/)).toBeVisible();
  expect(screen.queryByText('تم التحقق من حساب Google')).not.toBeInTheDocument();
  expect(readPendingGoogleState()).toBeNull();
  press('العودة للدخول بحساب Google');
  expect(await screen.findByText('الدخول بحساب Google')).toBeVisible();
});

it('resets back to MarketIntro if server pending cookie expired before refresh during Google signup', async () => {
  savePendingGoogleState({
    label: 'sara@gmail.com',
    suggestedName: 'سارة',
    mode: 'signup',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  openAuth('/auth', null, 'pilot.apps.googleusercontent.com');
  expect(await screen.findByText('الدخول بحساب Google')).toBeVisible();
  expect(screen.queryByLabelText('رقم هاتفك')).not.toBeInTheDocument();
});

it('cancels GoogleProfileStep via DELETE /api/auth/google/pending and returns to MarketIntro', async () => {
  savePendingGoogleState({
    label: 'sara@gmail.com',
    suggestedName: 'سارة',
    mode: 'signup',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/auth/google/pending') return Response.json({ ok: true });
    if (url.startsWith('/api/auth/me')) {
      return Response.json({
        user: null,
        googleClientId: 'pilot.apps.googleusercontent.com',
        pendingGoogle: {
          label: 'sara@gmail.com',
          suggestedName: 'سارة',
          mode: 'signup',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        },
      });
    }
    return Response.json({ items: [] });
  }));
  render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/auth']}><AppRoutes /></MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
  await screen.findByLabelText('رقم الهاتف');
  press('إلغاء');
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/auth/google/pending', expect.objectContaining({ method: 'DELETE' })));
  expect(await screen.findByText('الدخول بحساب Google')).toBeVisible();
});
