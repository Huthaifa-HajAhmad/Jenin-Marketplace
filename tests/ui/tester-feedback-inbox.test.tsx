// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/web/App';
import { navCount } from '../../src/web/lib/navigation';

const USER = {
  id: 'usr_buyer', aliasName: 'سلمى', area: 'جنين', role: 'user', phoneMasked: '+9705***222', phoneVerified: true,
  isAdultConfirmed: true, isApprovedMerchant: false, merchantApplicationStatus: 'none', shopName: null, isFlagged: false,
};
const thread = (unreadCount: number) => ({
  id: 'thr_1', listingId: 'lst_1', listingTitle: 'صواني', listingTitleAr: 'صواني', listingThumbUrl: null, listingChannel: 'personal',
  buyerId: 'usr_buyer', sellerId: 'usr_seller', counterpartyAlias: 'Asma', viewerRole: 'buyer', lastMessageBody: 'أكيد',
  lastMessageAt: '2026-12-23T20:02:00.000Z', messageCount: 6, unreadCount, updatedAt: '2026-12-23T20:02:00.000Z',
});
const MESSAGE = { id: 'msg_1', senderId: 'usr_seller', senderAlias: 'Asma', kind: 'text', bodyAr: 'Sure?', createdAt: '2026-12-23T20:02:00.000Z' };
const NOTIFICATION = {
  id: 'ntf_1', category: 'messages', eventType: 'message_received', entityType: 'thread', entityId: 'thr_1', titleAr: 'رسالة جديدة',
  bodyAr: 'وصلك رد جديد', lockScreenTitleAr: '', lockScreenBodyAr: '', actionPath: '/messages?threadId=thr_1', deliveryStatus: 'delivered',
  deliverAfterAt: null, deliveredAt: '2026-12-23T20:02:00.000Z', readAt: null, createdAt: '2026-12-23T20:02:00.000Z',
};

function open(route: string) {
  let unread = 3;
  const posted: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === 'POST') {
      posted.push(url);
      if (url === '/api/threads/thr_1/read') unread = 0;
      return Response.json({ updatedCount: 3 });
    }
    if (url.startsWith('/api/auth/me')) return Response.json({ user: USER });
    if (url === '/api/nav-counts') return Response.json({ unreadNotifications: unread, cartItems: 0, unreadMessages: unread, admin: null });
    if (url === '/api/threads') return Response.json({ items: [thread(unread)] });
    if (url === '/api/threads/thr_1/messages') return Response.json({ thread: thread(unread), messages: [MESSAGE] });
    if (url.startsWith('/api/notifications?') || url === '/api/notifications') {
      return Response.json({ items: [NOTIFICATION], unreadCount: 1, deferredCount: 0 });
    }
    return Response.json({ items: [] });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[route]}><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
  return posted;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows how many messages are unread, not how many were ever sent', async () => {
  open('/messages');
  const row = await screen.findByRole('link', { name: /Asma/ });
  expect(row).toHaveTextContent('3 غير مقروءة');
  expect(within(row).queryByText('6')).not.toBeInTheDocument();
});

it('clears the message counter when the conversation is opened', async () => {
  const posted = open('/messages?threadId=thr_1');
  await screen.findByText('Sure?');
  await waitFor(() => expect(posted).toContain('/api/threads/thr_1/read'));
  const rail = screen.getByRole('navigation', { name: 'خدمات الحساب' });
  await waitFor(() => expect(within(rail).getByRole('link', { name: 'الرسائل' })).not.toHaveAccessibleDescription());
});

it('keeps English text and names in their own direction', async () => {
  open('/messages?threadId=thr_1');
  expect(await screen.findByText('Sure?')).toHaveAttribute('dir', 'auto');
  expect(screen.getAllByText('Asma').some((name) => name.tagName === 'BDI')).toBe(true);
});

it('counts a new message once on the account badge', () => {
  const counts = { cart: 0, orders: 0, notifications: 5, messages: 2, admin: 1, adminQueues: null };
  expect(navCount('account', counts, false)).toBe(5);
  expect(navCount('account', counts, true)).toBe(6);
});

it('opens a notification from anywhere on its card and marks it read', async () => {
  const posted = open('/notifications');
  const card = await screen.findByRole('link', { name: 'رسالة جديدة' });
  expect(card).toHaveAttribute('href', '/messages?threadId=thr_1');
  expect(screen.queryByRole('link', { name: 'فتح' })).not.toBeInTheDocument();
  fireEvent.click(card);
  await waitFor(() => expect(posted).toContain('/api/notifications/ntf_1/read'));
});

it('keeps saved searches with the favourites instead of the notifications', async () => {
  open('/notifications');
  await screen.findByRole('heading', { name: 'صندوق الإشعارات' });
  expect(screen.queryByRole('heading', { name: 'عمليات البحث المحفوظة' })).not.toBeInTheDocument();
  cleanup();
  open('/favorites?q=جاكيت');
  expect(await screen.findByRole('heading', { name: 'عمليات البحث المحفوظة' })).toBeInTheDocument();
  expect(screen.getByLabelText('كلمات البحث')).toHaveValue('جاكيت');
});
