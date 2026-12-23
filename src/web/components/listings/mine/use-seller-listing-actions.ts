import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { errorText } from '@web/components/listings/Notice';
import { archiveSellerListing, renewListing, type SellerOwnListingDto } from '@web/lib/api';
import { invalidateAfterListingMutation } from '@web/lib/query-keys';

export type Panel = 'edit' | 'withdraw' | 'outside' | null;

/** Which panel is open under one seller listing, plus the renew and withdraw actions. */
export function useSellerListingActions(listing: SellerOwnListingDto) {
  const client = useQueryClient();
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const renew = useMutation({
    mutationFn: () => renewListing(listing.id, true),
    onSuccess: () => {
      setNotice('جُدّد الإعلان مجاناً.');
      return invalidateAfterListingMutation(client);
    },
  });
  const withdraw = useMutation({
    mutationFn: () => archiveSellerListing(listing.id),
    onSuccess: () => {
      setPanel(null);
      return invalidateAfterListingMutation(client);
    },
  });
  const error = errorText(renew.error) ?? errorText(withdraw.error);
  const toggle = (next: Panel) => setPanel((current) => (current === next ? null : next));
  const close = () => setPanel(null);
  return { panel, toggle, close, notice, renew, withdraw, error };
}

export type SellerListingActions = ReturnType<typeof useSellerListingActions>;
