// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupControls } from '../../src/web/components/admin/GroupControls';
import { useCheckoutClock, useCheckoutSession } from '../../src/web/components/cart/use-checkout-session';
import { useOrderIdParam } from '../../src/web/components/disputes/use-order-id-param';
import { useReliabilityNote } from '../../src/web/components/disputes/use-staff-actions';
import { usePhotoUploads, type UploadedPhoto } from '../../src/web/components/listings/create/use-photo-uploads';
import { useStaffReceipt } from '../../src/web/components/use-staff-receipt';
import type { AccessibleDisputeOrderDto, DisputeCaseDto } from '../../src/web/lib/disputes-api';
import { queryKeys } from '../../src/web/lib/query-keys';
import { useAccount } from '../../src/web/lib/use-account';
import type { ActionFeedback } from '../../src/web/lib/use-action-feedback';

function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const silentFeedback = {
  succeed: vi.fn(),
  fail: vi.fn(),
  clearError: vi.fn(),
  clear: vi.fn(),
} as unknown as ActionFeedback;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.sessionStorage.clear();
});

describe('staff receipt', () => {
  it('records a bank payment as held by the shop even when the default holder is the courier', async () => {
    const record = vi.fn(async () => ({}));
    const { result } = renderHook(
      () => useStaffReceipt({ amount: 1000, method: 'bank', chooseCustodian: true, defaultCustodian: 'courier', record }),
      { wrapper: wrapperFor(makeClient()) },
    );
    act(() => {
      result.current.changeValue('10');
      result.current.changeReference('TX1');
    });
    act(() => result.current.setConfirmed(true));
    act(() => result.current.submit());
    await waitFor(() => expect(record).toHaveBeenCalledWith('bank:TX1', 'shop'));
  });
});

describe('dispute reliability note', () => {
  it('goes back to the default event type when another case opens', () => {
    const { result } = renderHook(
      () => useReliabilityNote({ disputeId: 'd1', feedback: silentFeedback, refresh: () => undefined }, undefined),
      { wrapper: wrapperFor(makeClient()) },
    );
    act(() => {
      result.current.setEventType('no_show');
      result.current.setNotes('ملاحظة');
    });
    act(() => result.current.reset());
    expect(result.current.eventType).toBe('justified_refusal');
    expect(result.current.notes).toBe('');
  });
});

describe('dispute deep link', () => {
  it('switches to the staff tab when the order list loads before the case lists', () => {
    const setViewTab = vi.fn();
    const selectDispute = vi.fn();
    const orders = [{ id: 'o1', canOpenDispute: false, activeDisputeId: 'd1' }] as unknown as AccessibleDisputeOrderDto[];
    const staff = [{ id: 'd1', orderId: 'o1' }] as unknown as DisputeCaseDto[];
    const base = { orderIdParam: 'o1', orders, isStaff: true, selectOrder: vi.fn(), selectDispute, setViewTab };
    const { rerender } = renderHook((props: { mine?: DisputeCaseDto[]; staff?: DisputeCaseDto[] }) =>
      useOrderIdParam({ ...base, mine: props.mine, staff: props.staff }), { initialProps: {} });
    expect(selectDispute).toHaveBeenCalledWith('d1');
    rerender({ mine: [], staff });
    expect(setViewTab).toHaveBeenCalledWith('staff');
  });
});

describe('listing photos', () => {
  it('does not count a non-image file towards the photo limit', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ photoId: 'p8', displayUrl: '/d', thumbUrl: '/t' })));
    let photos: UploadedPhoto[] = Array.from({ length: 7 }, (_, i) => ({ photoId: `p${i}`, thumbUrl: `/t${i}` }));
    const onChange = (update: (prev: UploadedPhoto[]) => UploadedPhoto[]) => { photos = update(photos); };
    const { result } = renderHook(() => usePhotoUploads(photos, onChange));
    const image = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const pdf = new File(['x'], 'b.pdf', { type: 'application/pdf' });
    await act(() => result.current.addFiles([image, pdf]));
    expect(photos).toHaveLength(8);
    expect(result.current.error).toBeNull();
  });
});

describe('parcel group tools', () => {
  it('removes an earlier success message when extending the pickup fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith('/check-reminders') ? jsonResponse({}) : jsonResponse({ error: 'تعذر التمديد' }, 400)));
    render(<GroupControls groupId="grp_12345678" />, { wrapper: wrapperFor(makeClient()) });
    fireEvent.click(screen.getByRole('button', { name: 'فحص تذكيرات الاستلام' }));
    expect(await screen.findByText('تم فحص تذكيرات الاستلام لهذه المجموعة.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'تمديد مهلة الاستلام' }));
    fireEvent.change(screen.getByLabelText('سبب التمديد'), { target: { value: 'سفر المشتري' } });
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد التمديد' }));
    expect(await screen.findByText('تعذر التمديد')).toBeInTheDocument();
    expect(screen.queryByText('تم فحص تذكيرات الاستلام لهذه المجموعة.')).not.toBeInTheDocument();
  });
});

function useCheckoutHarness(searchParams: URLSearchParams) {
  const session = useCheckoutSession(searchParams, () => undefined);
  useCheckoutClock({ session, hasDecisionTimer: false, setNotice: () => undefined });
  return session;
}

describe('checkout hold', () => {
  it('never shows an already-expired hold from a link', () => {
    const shown: string[] = [];
    const listener = () => shown.push(window.sessionStorage.getItem('jenin_checkout_hold') ?? 'none');
    window.addEventListener('jenin:checkout-hold', listener);
    const expired = new URLSearchParams({ session: 's1', expiresAt: new Date(Date.now() - 60_000).toISOString() });
    const { result } = renderHook(() => useCheckoutHarness(expired), { wrapper: wrapperFor(makeClient()) });
    window.removeEventListener('jenin:checkout-hold', listener);
    expect(result.current.activeSession).toBeNull();
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every((value) => value === 'none')).toBe(true);
  });

  it('stops asking to focus the pay button once the hold expires', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useCheckoutHarness(new URLSearchParams()), { wrapper: wrapperFor(makeClient()) });
    act(() => result.current.beginSession({ checkoutSessionId: 's1', expiresAt: new Date(Date.now() + 2_000).toISOString() }, 'بدأ'));
    expect(result.current.focusSubmit).toBe(true);
    act(() => vi.advanceTimersByTime(3_000));
    expect(result.current.activeSession).toBeNull();
    expect(result.current.focusSubmit).toBe(false);
  });
});

describe('account on pages', () => {
  it('reuses a freshly loaded account instead of asking the server again', () => {
    const fetchMock = vi.fn(async () => jsonResponse({ user: null }));
    vi.stubGlobal('fetch', fetchMock);
    const client = makeClient();
    client.setQueryData(queryKeys.me(), { user: { id: 'u1', role: 'buyer', phoneVerified: true } });
    const { result } = renderHook(() => useAccount(), { wrapper: wrapperFor(client) });
    expect(result.current.userId).toBe('u1');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
