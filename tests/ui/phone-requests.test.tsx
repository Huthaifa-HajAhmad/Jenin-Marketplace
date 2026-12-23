// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PhoneConfirmationCard } from '../../src/web/components/admin/PhoneConfirmationCard';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REFERENCE = 'otp_11111111-2222-4333-8444-5555555a7c9e';

function waitingRequest() {
  const now = Date.now();
  return {
    reference: REFERENCE,
    phoneE164: '+970599777666',
    name: 'سارة',
    isMember: false,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 9 * 60_000).toISOString(),
  };
}

const bootstrapRecord = {
  id: 'pca_1', challengeId: 'otp_old-reference', phoneMasked: '+9705***001', staffActor: 'admin-bootstrap',
  evidenceNote: 'first-device bootstrap', confirmedAt: '2026-12-20T10:00:00.000Z',
};

function renderCard({ requests = [waitingRequest()], confirmStatus = 200, linkedReference = '' } = {}) {
  const sent: unknown[] = [];
  let waiting = requests;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/admin/phone-requests') return Response.json({ items: waiting });
    if (init?.method === 'POST') {
      sent.push(JSON.parse(String(init.body)));
      if (confirmStatus !== 200) return Response.json({ error: 'انتهت مهلة الطلب.' }, { status: confirmStatus });
      waiting = [];
      return Response.json({ ok: true });
    }
    return Response.json({ items: [bootstrapRecord] });
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><PhoneConfirmationCard userId="usr_admin" linkedReference={linkedReference} /></QueryClientProvider>);
  return sent;
}

/** Staff type the end of the number that WhatsApp or the phone shows as the sender. */
const typeSender = async (digits: string) =>
  fireEvent.change((await screen.findAllByLabelText(/آخر 4 أرقام/))[0]!, { target: { value: digits } });

it('shows who is waiting and confirms the number once the real sender matches', async () => {
  const sent = renderCard();
  const row = (await screen.findByText('+970 599 77• •••')).closest('li')!;
  expect(row).toHaveTextContent('سارة');
  // The end of the reference lets staff match this row to the message on the shop's phone.
  expect(row).toHaveTextContent('a7c9e');
  expect(row).not.toHaveTextContent(REFERENCE);

  await typeSender('٧٦٦٦');
  fireEvent.click(within(row).getByRole('button', { name: /وصلت رسالته/ }));
  expect(await screen.findByRole('status')).toHaveTextContent('تم تأكيد');
  expect(sent).toEqual([{ reference: REFERENCE, senderPhone: '+970599777666', note: 'رسالة واتساب' }]);
  await waitFor(() => expect(screen.queryByRole('button', { name: /وصلت رسالته/ })).not.toBeInTheDocument());
});

it('records a phone call as the proof when the visitor called instead', async () => {
  const sent = renderCard();
  await typeSender('7666');
  fireEvent.click(await screen.findByRole('button', { name: /اتصل من رقمه/ }));
  await waitFor(() => expect(sent).toMatchObject([{ note: 'مكالمة واردة' }]));
});

it('keeps the row and says why when the confirmation fails', async () => {
  renderCard({ confirmStatus: 409 });
  await typeSender('7666');
  fireEvent.click(await screen.findByRole('button', { name: /وصلت رسالته/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('انتهت مهلة الطلب.');
  expect(screen.getByText('+970 599 77• •••')).toBeInTheDocument();
});

it('says what to do when nobody is waiting, with no form to fill', async () => {
  renderCard({ requests: [] });
  expect(await screen.findByText(/لا أحد ينتظر/)).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});

it('keeps past confirmations folded, in Arabic and without internal references', async () => {
  renderCard();
  const history = (await screen.findByText('آخر التأكيدات')).closest('details')!;
  expect(history).not.toHaveAttribute('open');
  expect(history).toHaveTextContent('تفعيل دخول المشرف');
  expect(history).not.toHaveTextContent('bootstrap');
  expect(history).not.toHaveTextContent('otp_');
});

it('puts the request from the WhatsApp link first, and still waits for a tap', async () => {
  const older = { ...waitingRequest(), reference: 'otp_older', phoneE164: '+970599000222' };
  const sent = renderCard({ requests: [older, waitingRequest()], linkedReference: REFERENCE });
  const [first] = await screen.findAllByRole('button', { name: 'وصلت رسالته' });
  expect(first!.closest('li')).toHaveTextContent('+970 599 77• •••');
  expect(first!.closest('li')).toHaveTextContent('الطلب الذي فتحته');
  expect(sent).toEqual([]);

  await typeSender('7666');
  fireEvent.click(first!);
  expect(await screen.findByText(/تم تأكيد/)).toBeInTheDocument();
  expect(screen.queryByText(/لم يعد صالحاً/)).not.toBeInTheDocument();
});

it('explains a WhatsApp link that cannot be confirmed, such as from a visitor without an invitation', async () => {
  renderCard({ requests: [], linkedReference: 'otp_unknown' });
  expect(await screen.findByText(/لم يعد صالحاً/)).toHaveTextContent('رابط دعوة');
});

it('refuses a message sent from another number, even when it carries the right link', async () => {
  const sent = renderCard({ linkedReference: REFERENCE });
  const confirm = await screen.findByRole('button', { name: 'وصلت رسالته' });
  expect(confirm).toBeDisabled();
  // The hidden digits are what staff must read from WhatsApp, so the page never shows them.
  expect(document.body).not.toHaveTextContent('7666');
  await typeSender('1234');
  expect(confirm).toBeDisabled();
  expect(screen.getByText(/لا تؤكد/)).toBeInTheDocument();
  expect(sent).toEqual([]);
});
