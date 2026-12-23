import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addFavoriteApi, fetchFavoriteStatus, removeFavoriteApi } from '@web/lib/notification-api';
import { queryKeys } from '@web/lib/query-keys';
import { useMe } from '@web/lib/use-shell';

/** Whether this listing is a favourite, and a mutation that flips it. */
export function useFavoriteToggle(listingId: string) {
  const client = useQueryClient();
  const { data: meData } = useMe();
  const userId = meData?.user?.id ?? null;
  const statusKey = queryKeys.favoriteStatus(userId, listingId);

  const { data } = useQuery({
    queryKey: statusKey,
    queryFn: () => fetchFavoriteStatus(listingId),
    enabled: Boolean(listingId),
  });
  const isFavorited = Boolean(data?.isFavorited);

  const toggle = useMutation({
    mutationFn: (): Promise<{ isFavorited: boolean }> => (isFavorited ? removeFavoriteApi(listingId) : addFavoriteApi(listingId)),
    onSuccess: (res) => {
      client.setQueryData(statusKey, { isFavorited: res.isFavorited });
      return client.invalidateQueries({ queryKey: queryKeys.favorites(userId) });
    },
  });
  return { isFavorited, toggle };
}
