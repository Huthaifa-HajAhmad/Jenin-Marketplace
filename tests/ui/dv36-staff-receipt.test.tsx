// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { StaffReceipt } from '@web/components/StaffReceipt';
import { pickSelectOption } from './select-helper';

afterEach(cleanup);

it('requires the exact amount and fresh confirmation after switching to bank payment', async () => {
  const record = vi.fn(async (receiptRef: string) => ({ receiptRef }));
  render(<QueryClientProvider client={new QueryClient()}>
    <StaffReceipt label="تسجيل الدفع" amount={1050} record={record} />
  </QueryClientProvider>);
  const button = screen.getByRole('button') as HTMLButtonElement;
  const amount = screen.getByLabelText(/المبلغ بالشيكل/);
  fireEvent.change(amount, { target: { value: '10' } });
  fireEvent.change(screen.getByLabelText(/رقم الإيصال/), { target: { value: 'ABC123' } });
  fireEvent.click(screen.getByRole('checkbox'));
  expect(button.disabled).toBe(true);
  fireEvent.change(amount, { target: { value: '١٠٫٥٠' } });
  fireEvent.click(screen.getByRole('checkbox'));
  expect(button.disabled).toBe(false);
  pickSelectOption(screen.getByRole('combobox'), 'bank');
  expect(button.disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/سجل البنك/));
  fireEvent.click(button);
  await waitFor(() => expect(record.mock.calls[0]?.[0]).toBe('bank:ABC123'));
});

it('records the actual collector for a courier inspection fee', async () => {
  const record = vi.fn(async (ref: string, holder: string) => ({ ref, holder }));
  render(<QueryClientProvider client={new QueryClient()}>
    <StaffReceipt chooseCustodian label="رسوم الفحص" amount={500} record={record} />
  </QueryClientProvider>);
  pickSelectOption(screen.getByLabelText(/مستلم المبلغ/), 'courier');
  fireEvent.change(screen.getByLabelText(/المبلغ بالشيكل/), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText(/رقم الإيصال/), { target: { value: 'R123' } });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(record).toHaveBeenCalledWith('cash:R123', 'courier'));
  expect((await screen.findByRole('status')).textContent).toContain('R123');
  expect((await screen.findByRole('status')).textContent).not.toContain('cash:');
});

it('defaults custodian to shop when switching an order handover to bank payment', async () => {
  const record = vi.fn(async (ref: string, holder: string) => ({ ref, holder }));
  render(<QueryClientProvider client={new QueryClient()}>
    <StaffReceipt chooseCustodian defaultCustodian="courier" label="تسجيل الدفع والتسليم" amount={500} record={record} />
  </QueryClientProvider>);
  const holderSelect = screen.getByLabelText(/مستلم المبلغ/);
  expect(holderSelect.getAttribute('data-value')).toBe('courier');
  pickSelectOption(screen.getByLabelText('طريقة الدفع'), 'bank');
  expect(holderSelect.getAttribute('data-value')).toBe('shop');
  fireEvent.change(screen.getByLabelText(/المبلغ بالشيكل/), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText(/رقم الإيصال/), { target: { value: 'B99' } });
  fireEvent.click(screen.getByLabelText(/سجل البنك/));
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(record).toHaveBeenCalledWith('bank:B99', 'shop'));
});

it('does not ask how the buyer paid when cash is the only way', async () => {
  const record = vi.fn(async (ref: string, holder: string) => ({ ref, holder }));
  render(<QueryClientProvider client={new QueryClient()}>
    <StaffReceipt cashOnly label="تحصيل نقدي" amount={500} record={record} />
  </QueryClientProvider>);
  expect(screen.queryByLabelText('طريقة الدفع')).toBeNull();
  fireEvent.change(screen.getByLabelText(/المبلغ بالشيكل/), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText(/رقم الإيصال/), { target: { value: 'C77' } });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(record).toHaveBeenCalledWith('cash:C77', 'shop'));
});

it('needs a receipt number for a bank payment but not for cash', async () => {
  const record = vi.fn(async (ref: string) => ({ ref }));
  render(<QueryClientProvider client={new QueryClient()}>
    <StaffReceipt label="تسجيل الدفع" amount={500} record={record} />
  </QueryClientProvider>);
  const button = screen.getByRole('button') as HTMLButtonElement;
  fireEvent.change(screen.getByLabelText('المبلغ بالشيكل'), { target: { value: '5' } });
  pickSelectOption(screen.getByLabelText('طريقة الدفع'), 'bank');
  fireEvent.click(screen.getByRole('checkbox'));
  expect(button.disabled).toBe(true);
  pickSelectOption(screen.getByLabelText('طريقة الدفع'), 'cash');
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(button);
  await waitFor(() => expect(record.mock.calls[0]?.[0]).toMatch(/^cash:[0-9A-F]{8}$/));
});
