// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SellerOffer } from '@web/components/SellerOffer';
import { respondOffer, type OfferDto } from '@web/lib/api';

vi.mock('@web/lib/api', () => ({ respondOffer: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function show(turn: OfferDto['turn']) {
  const offer: OfferDto = {
    id: 'o', listingId: 'l', listingTitle: 'سترة', variantId: 'v', sizeLabel: 'M',
    buyerId: 'b', sellerId: 's', offeredPriceAgorot: 8000, counterPriceAgorot: 9000,
    agreedPriceAgorot: null, turn, status: 'countered', expiresAt: '2027-01-01', acceptedCheckoutExpiresAt: null,
  };
  vi.mocked(respondOffer).mockResolvedValue({ offer });
  render(<QueryClientProvider client={new QueryClient()}><SellerOffer offer={offer} /></QueryClientProvider>);
}

it('lets the seller counter on their turn using Arabic digits and rejects invalid prices', async () => {
  show('seller');
  const input = screen.getByLabelText('السعر المقابل بالشيكل');
  fireEvent.change(input, { target: { value: '٠' } });
  fireEvent.click(screen.getByText('إرسال عرض مقابل'));
  expect(respondOffer).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '٩٥٫٥٠' } });
  fireEvent.click(screen.getByText('إرسال عرض مقابل'));
  await waitFor(() => expect(respondOffer).toHaveBeenCalledWith('o', { action: 'counter', counterPriceAgorot: 9550 }));
});

it('hides seller actions while the buyer considers a counteroffer', () => {
  show('buyer');
  expect(screen.queryByRole('button')).toBeNull();
});

it('shows the latest offer and accepts the displayed Arabic maximum only with valid grouping', async () => {
  show('seller');
  expect(screen.getByText('₪90')).toBeTruthy();
  const input = screen.getByLabelText('السعر المقابل بالشيكل');
  const submit = screen.getByText('إرسال عرض مقابل');
  fireEvent.change(input, { target: { value: '٩٥٬٥٠' } });
  fireEvent.click(submit);
  expect(respondOffer).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '١٠٠٬٠٠٠' } });
  fireEvent.click(submit);
  await waitFor(() => expect(respondOffer).toHaveBeenCalledWith('o', { action: 'counter', counterPriceAgorot: 10000000 }));
});
