// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { AdminMember } from '../../src/shared/contracts/admins';
import { AdminsCard } from '../../src/web/components/admin/AdminsCard';

const OWNER: AdminMember = { id: 'usr_1', name: 'هدى', phoneE164: '+970599000001', isYou: true, isPrimary: true, hasPassword: true };
const LAYLA: AdminMember = { id: 'usr_2', name: 'ليلى', phoneE164: '+970599777666', isYou: false, isPrimary: false, hasPassword: true };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** A small stand-in for the server that keeps the list of admins. */
function show(items: AdminMember[]) {
  const sent: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (method !== 'GET') sent.push(`${method} ${String(input)} ${init?.body ?? ''}`.trim());
    if (method === 'POST') items = [...items, LAYLA];
    if (String(input).endsWith('/password')) items = items.map((item) => (String(input).includes(item.id) ? { ...item, hasPassword: false } : item));
    else if (method === 'DELETE') items = items.filter((item) => !String(input).endsWith(item.id));
    return Response.json({ items });
  }));
  render(<QueryClientProvider client={new QueryClient()}><AdminsCard userId="usr_1" /></QueryClientProvider>);
  return sent;
}

it('adds an admin by name and number, and says what they do next', async () => {
  const sent = show([OWNER]);
  expect(await screen.findByText('هدى')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'إضافة مدير' }));
  fireEvent.change(screen.getByLabelText('الاسم'), { target: { value: 'ليلى' } });
  fireEvent.change(screen.getByLabelText('رقم الهاتف'), { target: { value: '0599777666' } });
  fireEvent.click(screen.getByRole('button', { name: 'إضافة' }));
  expect(await screen.findByRole('status')).toHaveTextContent('أضفنا ليلى. ليدخل، يفتح صفحة الدخول ويكتب رقمه');
  expect(sent).toEqual(['POST /api/admin/admins {"name":"ليلى","phone":"0599777666"}']);
  expect(await screen.findByText('+970 599 777 666')).toBeInTheDocument();
});

it('removes another admin only after a second tap, and offers no removal for yourself', async () => {
  const sent = show([OWNER, LAYLA]);
  await screen.findByText('ليلى');
  expect(screen.queryByRole('button', { name: 'إزالة هدى من الإدارة' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'إزالة ليلى من الإدارة' }));
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'تأكيد الإزالة' }));
  await waitFor(() => expect(screen.queryByText('ليلى')).not.toBeInTheDocument());
  expect(sent).toEqual(['DELETE /api/admin/admins/usr_2']);
});

it('resets a forgotten password after a second tap, and says what happens next', async () => {
  const sent = show([OWNER, LAYLA]);
  await screen.findByText('ليلى');
  expect(screen.queryByRole('button', { name: 'إعادة ضبط كلمة سر هدى' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'إعادة ضبط كلمة سر ليلى' }));
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'تأكيد إعادة الضبط' }));
  expect(await screen.findByText('بلا كلمة سر بعد')).toBeInTheDocument();
  expect(sent).toEqual(['DELETE /api/admin/admins/usr_2/password']);
  // There is nothing left to reset.
  expect(screen.queryByRole('button', { name: 'إعادة ضبط كلمة سر ليلى' })).not.toBeInTheDocument();
});
