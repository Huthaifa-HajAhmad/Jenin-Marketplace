// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminModerationPage } from '@web/pages/AdminModerationPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows the reconciliation warning beside only the blocked settlement', async () => {
  const error = 'توقف الصرف لوجود دفعة غير محسومة من تسوية سابقة لهذا البائع.';
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/auth/me') return Response.json({ user: { id: 'staff', role: 'staff' } });
    if (url === '/api/admin/payment-review') return Response.json({ items: [{
      id: 'one', operationType: 'seller_payout', entityId: 'old', status: 'pending', amountAgorot: 9500,
      createdAt: '2026-12-10T10:00:00Z', receipt: 'REF-123', replacements: ['second'],
    }] });
    if (url === '/api/admin/settlements') return Response.json({
      eligibleSellers: [],
      settlements: ['first', 'second'].map(id => ({ id, sellerAlias: id, netDisbursedAgorot: 9500, status: 'ready' })),
    });
    if (url === '/api/admin/settlements/second/mark-paid') return Response.json({ error }, { status: 409 });
    return Response.json({ items: [] });
  }));
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/admin?tab=finance']}><AdminModerationPage /></MemoryRouter></QueryClientProvider>);
  const buttons = await screen.findAllByRole('button', { name: 'تأكيد صرف الدفعة' });
  fireEvent.click(buttons[1]!);
  const warning = await screen.findByRole('alert');
  expect(await screen.findByText('REF-123')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'مراجعة الدفعات' }).getAttribute('href')).toBe('#payment-review');
  expect(screen.queryByText('تسجيل نتيجة التحقق')).toBeNull();
  expect(warning.textContent).toBe(error);
  expect(buttons[1]!.parentElement?.contains(warning)).toBe(true);
  expect(buttons[0]!.parentElement?.contains(warning)).toBe(false);
});

it('lets an admin document an uncertain payment without claiming it was paid', async () => {
  const record = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/auth/me') return Response.json({ user: { id: 'boss', role: 'admin' } });
    if (url === '/api/admin/settlements') return Response.json({ settlements: [], eligibleSellers: [] });
    if (url === '/api/admin/payment-review') return Response.json({ items: [{
      id: 'one', operationType: 'buyer_refund', entityId: 'old', status: 'pending', amountAgorot: 9500,
      createdAt: '2026-12-10T10:00:00Z', receipt: null, replacements: [], reviewable: 1,
    }] });
    if (url === '/api/admin/payment-review/one') record(JSON.parse(String(init?.body)));
    return Response.json({ items: [] });
  }));
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/admin?tab=finance']}><AdminModerationPage /></MemoryRouter></QueryClientProvider>);
  fireEvent.change(await screen.findByLabelText('مرجع الدليل'), { target: { value: 'bank-123' } });
  fireEvent.change(screen.getByLabelText('سبب القرار'), { target: { value: 'بانتظار الكشف' } });
  fireEvent.click(screen.getByText('تسجيل نتيجة التحقق'));
  await screen.findByText('تم حفظ الملاحظة وبقيت العملية معلّقة.');
  expect(record).toHaveBeenCalledWith({ outcome: 'unknown', reason: 'بانتظار الكشف', evidence: 'bank-123' });
});
