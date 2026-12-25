// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { markStorySeen } from '../../src/web/components/auth/story/story-seen';
import { AuthPage } from '../../src/web/pages/AuthPage';

beforeEach(markStorySeen);
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

const ADMIN = {
  id: 'usr_1', aliasName: 'هدى', area: 'جنين', role: 'admin', phoneMasked: '+9705***001', phoneVerified: true,
  isAdultConfirmed: true, isApprovedMerchant: false, merchantApplicationStatus: 'none', shopName: null, isFlagged: false, needsPassword: false,
};
const PASSWORD = 'زيتون-جنين-2026';

/** A small stand-in for the server: it knows one admin, who may be signed in and may have a password. */
function open({ me = null as typeof ADMIN | null, loadsAccountOnce = false } = {}) {
  let loads = 0;
  const sent: Array<[string, unknown]> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/auth/me' && loadsAccountOnce && (loads += 1) > 1) return Response.json({ error: 'تعذّر الاتصال.' }, { status: 500 });
    if (url === '/api/auth/me') return Response.json({ user: me });
    if (init?.method !== 'POST') return Response.json({ cart: 0, notifications: 0, messages: 0, admin: 0 });
    const body = JSON.parse(String(init.body)) as { password?: string; currentPassword?: string };
    sent.push([url, body]);
    if (url === '/api/auth/request-otp') return Response.json({ phoneE164: '+970599000001', passwordRequired: true });
    if (url === '/api/auth/password-sign-in') {
      if (body.password !== PASSWORD) return Response.json({ error: 'كلمة السر غير صحيحة.' }, { status: 403 });
      me = ADMIN;
      return Response.json({ user: me });
    }
    if (url === '/api/auth/logout') me = null;
    if (url === '/api/auth/password') {
      if (me && !me.needsPassword && body.currentPassword !== PASSWORD) return Response.json({ error: 'كلمة السر الحالية غير صحيحة.' }, { status: 403 });
      me = ADMIN;
    }
    return Response.json({ ok: true });
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/auth']}><AuthPage /></MemoryRouter></QueryClientProvider>);
  return sent;
}

async function typePhone() {
  fireEvent.change(await screen.findByLabelText('رقم هاتفك'), { target: { value: '0599000001' } });
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));
  return await screen.findByLabelText('كلمة السر');
}

it('takes an admin from the number to the password to the account', async () => {
  const sent = open();
  const password = await typePhone();
  expect(password).toHaveFocus();
  expect(password).toHaveAttribute('autocomplete', 'current-password');
  // Lets a password manager save the number and the password together.
  expect(document.querySelector('input[autocomplete="username"]')).toHaveValue('0599000001');
  expect(screen.queryByRole('link', { name: 'افتح واتساب' })).not.toBeInTheDocument();

  const enter = screen.getByRole('button', { name: 'دخول' });
  expect(enter).toBeDisabled();
  fireEvent.change(password, { target: { value: 'wrong' } });
  fireEvent.click(enter);
  expect(await screen.findByRole('alert')).toHaveTextContent('كلمة السر غير صحيحة.');

  fireEvent.change(password, { target: { value: PASSWORD } });
  fireEvent.click(enter);
  expect(await screen.findByRole('heading', { name: /حسابك موثّق/ })).toBeInTheDocument();
  expect(sent.at(-1)).toEqual(['/api/auth/password-sign-in', { phone: '0599000001', password: PASSWORD }]);
});

it('shows the password on request, and goes back to change the number', async () => {
  open();
  const password = await typePhone();
  expect(password).toHaveAttribute('type', 'password');
  fireEvent.click(screen.getByRole('button', { name: 'إظهار كلمة السر' }));
  expect(password).toHaveAttribute('type', 'text');
  fireEvent.click(screen.getByRole('button', { name: 'تغيير' }));
  expect(await screen.findByLabelText('رقم هاتفك')).toHaveValue('0599000001');
});

it('asks an admin without a password to choose one before anything else', async () => {
  const sent = open({ me: { ...ADMIN, needsPassword: true } });
  const password = await screen.findByLabelText('كلمة السر الجديدة');
  expect(password).toHaveAttribute('autocomplete', 'new-password');
  const save = screen.getByRole('button', { name: 'حفظ' });
  fireEvent.change(password, { target: { value: 'قصيرة' } });
  expect(save).toBeDisabled();
  fireEvent.change(password, { target: { value: PASSWORD } });
  fireEvent.click(save);
  expect(await screen.findByRole('heading', { name: /حسابك موثّق/ })).toBeInTheDocument();
  expect(sent).toEqual([['/api/auth/password', { password: PASSWORD }]]);
});

it('moves on when the password is saved but the account cannot be loaded again', async () => {
  open({ me: { ...ADMIN, needsPassword: true }, loadsAccountOnce: true });
  fireEvent.change(await screen.findByLabelText('كلمة السر الجديدة'), { target: { value: PASSWORD } });
  fireEvent.click(screen.getByRole('button', { name: 'حفظ' }));
  expect(await screen.findByRole('heading', { name: /حسابك موثّق/ })).toBeInTheDocument();
});

it('enters with the sign-in answer alone, so a lost second request costs no try', async () => {
  const sent = open({ loadsAccountOnce: true });
  fireEvent.change(await typePhone(), { target: { value: PASSWORD } });
  fireEvent.click(screen.getByRole('button', { name: 'دخول' }));
  expect(await screen.findByRole('heading', { name: /حسابك موثّق/ })).toBeInTheDocument();
  expect(sent.filter(([url]) => url === '/api/auth/password-sign-in')).toHaveLength(1);
});

it('lets somebody leave the choose-a-password screen by signing out', async () => {
  open({ me: { ...ADMIN, needsPassword: true } });
  await screen.findByLabelText('كلمة السر الجديدة');
  fireEvent.click(screen.getByRole('button', { name: 'تسجيل الخروج' }));
  expect(await screen.findByLabelText('رقم هاتفك')).toBeInTheDocument();
});

it('changes the password from the account page, with the current one', async () => {
  const sent = open({ me: ADMIN });
  fireEvent.click(await screen.findByText('تغيير كلمة السر'));
  const save = screen.getByRole('button', { name: 'حفظ كلمة السر' });
  fireEvent.change(screen.getByLabelText('كلمة السر الحالية'), { target: { value: 'wrong' } });
  fireEvent.change(screen.getByLabelText('كلمة السر الجديدة'), { target: { value: 'كلمة-جديدة-77' } });
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent('الحالية');
  fireEvent.change(screen.getByLabelText('كلمة السر الحالية'), { target: { value: PASSWORD } });
  fireEvent.click(save);
  expect(await screen.findByRole('status')).toHaveTextContent('وخرجت الأجهزة الأخرى');
  expect(sent.at(-1)).toEqual(['/api/auth/password', { password: 'كلمة-جديدة-77', currentPassword: PASSWORD }]);
  await waitFor(() => expect(screen.getByLabelText('كلمة السر الحالية')).toHaveValue(''));
});

it('offers no password to members', async () => {
  open({ me: { ...ADMIN, role: 'user' } });
  await screen.findByRole('heading', { name: /حسابك موثّق/ });
  expect(screen.queryByText('تغيير كلمة السر')).not.toBeInTheDocument();
});
