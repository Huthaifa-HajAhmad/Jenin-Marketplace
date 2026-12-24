// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';
import { savePendingPhoneState } from '../../src/web/lib/http';

const MEMBER = {
  id: 'usr_1', aliasName: 'سلمى', area: 'جنين', role: 'user', phoneMasked: '+9705***222', phoneVerified: true,
  isAdultConfirmed: true, isApprovedMerchant: false, merchantApplicationStatus: 'none', shopName: null, isFlagged: false,
};
const FIRST = 'أم محمد تبيع فستاناً لبسته مرة واحدة';
const SECOND = 'أبو خليل يخفّض جاكيتات الموسم الماضي';

function openAuth(path = '/auth', user: typeof MEMBER | null = null) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
    Response.json(String(input).startsWith('/api/auth/me') ? { user } : { items: [] })));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('tells a first-time visitor four scenes, then asks for the phone number', async () => {
  openAuth();
  expect(await screen.findByRole('heading', { name: FIRST })).toHaveFocus();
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
  await screen.findByRole('heading', { name: FIRST });
  press('تخطٍّ');
  expect(screen.getByLabelText('رقم هاتفك')).toBeInTheDocument();
  cleanup();
  openAuth();
  expect(await screen.findByLabelText('رقم هاتفك')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: FIRST })).not.toBeInTheDocument();
});

it('can be replayed from the phone step without losing a typed number', async () => {
  openAuth();
  await screen.findByRole('heading', { name: FIRST });
  press('تخطٍّ');
  fireEvent.change(screen.getByLabelText('رقم هاتفك'), { target: { value: '0591234567' } });
  press('كيف يعمل السوق؟');
  expect(screen.getByRole('heading', { name: FIRST })).toBeInTheDocument();
  press('تخطٍّ');
  expect(screen.getByLabelText('رقم هاتفك')).toHaveValue('0591234567');
});

it('never stands between a visitor and a sign-in that has already started', async () => {
  savePendingPhoneState({ phone: '0591234567', expiresAt: '2099-01-01T00:00:00.000Z', reference: 'ref', staffWhatsapp: '970591111111' });
  openAuth();
  expect(await screen.findByRole('link', { name: /افتح واتساب/ })).toBeInTheDocument();
  // Changing the number returns to the phone step, not to a story that was never opened.
  press('تغيير');
  expect(screen.getByLabelText('رقم هاتفك')).toBeInTheDocument();
});

it('steps aside on the first-admin set-up address', async () => {
  openAuth('/auth#setup');
  expect(await screen.findByLabelText('رقم هاتفك')).toBeInTheDocument();
});

it('is told to an invited visitor, whose invitation still works afterwards', async () => {
  // This invitation contains the word "setup", but it is not the set-up address.
  window.location.hash = '#invite=setup_abc';
  openAuth('/auth#invite=setup_abc');
  await screen.findByRole('heading', { name: FIRST });
  press('تخطٍّ');
  fireEvent.change(screen.getByLabelText('رقم هاتفك'), { target: { value: '0591234567' } });
  press('متابعة');
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/auth/request-otp', expect.objectContaining({
    headers: expect.objectContaining({ 'X-Invitation': 'setup_abc' }),
  })));
});

it('does not block sign-in when the browser refuses to store anything', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
  openAuth();
  await screen.findByRole('heading', { name: FIRST });
  press('تخطٍّ');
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
  await screen.findByRole('heading', { name: FIRST });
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
