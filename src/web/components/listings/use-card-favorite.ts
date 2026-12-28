import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addFavoriteApi, fetchFavorites, removeFavoriteApi } from '@web/lib/notification-api';
import { queryKeys } from '@web/lib/query-keys';
import { isAccountVerified } from '@web/lib/auth-api';
import { useMe } from '@web/lib/use-shell';

/**
 * Favourite state for one browse card. userId is null for anyone the server would
 * not let save favourites (no verified phone or no age confirmation).
 */
export function useCardFavorite(listingId: string) {
  const client = useQueryClient();
  const { data: me } = useMe();
  const userId = isAccountVerified(me?.user) && me?.user?.isAdultConfirmed ? me.user.id : null;

  const favorites = useQuery({
    queryKey: queryKeys.favorites(userId),
    queryFn: fetchFavorites,
    enabled: userId !== null,
  });
  const isSaved = Boolean(favorites.data?.items.some((item) => item.listingId === listingId));

  const toggle = useMutation({
    mutationFn: (): Promise<{ isFavorited: boolean }> => (isSaved ? removeFavoriteApi(listingId) : addFavoriteApi(listingId)),
    onSuccess: (res) => {
      client.setQueryData(queryKeys.favoriteStatus(userId, listingId), { isFavorited: res.isFavorited });
      return client.invalidateQueries({ queryKey: queryKeys.favorites(userId) });
    },
  });
  return { userId, favorites, isSaved, toggle };
}
