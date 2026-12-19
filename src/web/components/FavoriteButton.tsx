import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart } from 'lucide-react';
import {
  addFavoriteApi,
  fetchFavoriteStatus,
  removeFavoriteApi,
} from '@web/lib/notification-api';

export interface FavoriteButtonProps {
  listingId: string;
  className?: string;
}

export function FavoriteButton({ listingId, className = '' }: FavoriteButtonProps) {
  const qc = useQueryClient();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['favorite-status', listingId],
    queryFn: () => fetchFavoriteStatus(listingId),
    enabled: Boolean(listingId),
  });

  const isFavorited = Boolean(data?.isFavorited);

  const toggleMutation = useMutation({
    mutationFn: async () => {
      if (isFavorited) {
        return removeFavoriteApi(listingId);
      }
      return addFavoriteApi(listingId);
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      qc.setQueryData(['favorite-status', listingId], { isFavorited: res.isFavorited });
      qc.invalidateQueries({ queryKey: ['favorites'] });
    },
    onError: (err) => {
      setErrorMsg((err as Error).message);
    },
  });

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        aria-pressed={isFavorited}
        disabled={toggleMutation.isPending}
        onClick={() => toggleMutation.mutate()}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-medium transition ${
          isFavorited
            ? 'border-[#b91c1c] bg-[#fef2f2] text-[#991b1b] hover:bg-[#fee2e2]'
            : 'border-[#d7dfd9] bg-white text-[#1c2b23] hover:bg-[#f4f7f5]'
        } disabled:opacity-60 ${className}`}
      >
        <Heart className={`h-4 w-4 ${isFavorited ? 'fill-current' : ''}`} />
        <span>{isFavorited ? 'في المفضلة' : 'إضافة للمفضلة'}</span>
      </button>
      {errorMsg && <span className="text-xs text-[#991b1b]">{errorMsg}</span>}
    </div>
  );
}
