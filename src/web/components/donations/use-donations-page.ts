import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useDonationMutations } from '@web/components/donations/use-donation-mutations';
import { fetchDonationListingDetail, fetchDonationListings, fetchMyDonationActivity } from '@web/lib/donation-api';
import { queryKeys } from '@web/lib/query-keys';
import { useAccount } from '@web/lib/use-account';

export type DonationTab = 'discover' | 'mine';

/** The tab and the opened donation live in the address (?tab=mine, ?listingId=...), so links can open them. */
function useDonationAddress() {
  const [searchParams, setSearchParams] = useSearchParams();
  const update = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(searchParams);
    change(next);
    setSearchParams(next);
  };
  const requestIdParam = searchParams.get('requestId')?.trim() || null;
  return {
    listingIdParam: searchParams.get('listingId'),
    requestIdParam,
    tab: (searchParams.get('tab') === 'mine' || Boolean(requestIdParam) ? 'mine' : 'discover') as DonationTab,
    changeTab: (nextTab: DonationTab) =>
      update((next) => {
        if (nextTab === 'mine') {
          next.set('tab', 'mine');
          next.delete('listingId');
        } else {
          next.delete('tab');
          next.delete('requestId');
        }
      }),
    selectListing: (listingId: string | null) =>
      update((next) => {
        if (listingId) {
          next.set('listingId', listingId);
          next.delete('tab');
          next.delete('requestId');
        } else {
          next.delete('listingId');
        }
      }),
  };
}

/** Available donations (searchable), the opened one, and the user's own donations and requests. */
function useDonationData(userId: string | null, isVerified: boolean, listingIdParam: string | null) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const discovery = useQuery({
    queryKey: queryKeys.donationListings(userId, { q: searchQuery, category: selectedCategory }),
    queryFn: () => fetchDonationListings({ q: searchQuery, category: selectedCategory }),
    enabled: isVerified,
  });
  const focusedDetail = useQuery({
    queryKey: queryKeys.donationListingDetail(userId, listingIdParam ?? ''),
    queryFn: () => fetchDonationListingDetail(listingIdParam!),
    enabled: Boolean(isVerified && listingIdParam),
    retry: false,
  });
  const myActivity = useQuery({
    queryKey: queryKeys.donationsMine(userId),
    queryFn: fetchMyDonationActivity,
    enabled: isVerified,
  });
  return { searchQuery, setSearchQuery, selectedCategory, setSelectedCategory, discovery, focusedDetail, myActivity };
}

/** All state of the donations page. Only adults with a verified account may take part. */
export function useDonationsPage() {
  const { me, userId, verified } = useAccount();
  const isVerified = Boolean(verified && me.data?.user?.isAdultConfirmed);
  const address = useDonationAddress();
  const data = useDonationData(userId, isVerified, address.listingIdParam);
  const mutations = useDonationMutations();
  const items = data.discovery.data?.items ?? [];
  const { listingIdParam } = address;
  const focusedItem = listingIdParam
    ? (data.focusedDetail.data?.item ?? items.find((i) => i.id === listingIdParam) ?? null)
    : null;
  return { me, isVerified, ...address, ...data, mutations, items, focusedItem };
}

export type DonationsPageState = ReturnType<typeof useDonationsPage>;
