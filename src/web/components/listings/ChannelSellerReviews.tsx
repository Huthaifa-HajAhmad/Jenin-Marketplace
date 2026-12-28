import { useQuery } from '@tanstack/react-query';
import type { SellerChannel } from '@domain/pricing/fees';
import { PublicSellerReviewsSection } from '@web/components/reviews/PublicSellerReviewsSection';
import { fetchPublicSellerReviews } from '@web/lib/review-api';
import { queryKeys } from '@web/lib/query-keys';

/**
 * Public reviews for the seller, limited to the listing's channel. A personal
 * listing asks for personal reviews only, so a shop's name or badge never
 * appears next to someone's private resale.
 */
export function ChannelSellerReviews({ sellerId, channel }: { sellerId: string; channel: SellerChannel }) {
  const { data } = useQuery({
    queryKey: queryKeys.sellerReviews(sellerId, channel),
    queryFn: () => fetchPublicSellerReviews(sellerId, channel),
  });
  if (!data?.reviews?.length) return null;
  return (
    <div className="lg:col-span-12">
      <PublicSellerReviewsSection sellerReviewsData={data} />
    </div>
  );
}
