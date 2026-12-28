import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OTHER_TOWN, TOWNS } from '@web/components/auth/towns';
import { parseShekelsToAgorot } from '@web/lib/formatters';
import {
  checkSavedSearchApi,
  createSavedSearchApi,
  deleteSavedSearchApi,
  fetchSavedSearches,
  toggleSavedSearchApi,
} from '@web/lib/notification-api';
import { queryKeys } from '@web/lib/query-keys';
import { useActionFeedback } from '@web/lib/use-action-feedback';

interface SavedSearchDraft {
  labelAr: string;
  queryText: string;
  category: string;
  area: string;
  maxPriceInput: string;
  townSelectValue: string;
}

/** Reads the optional price limit in shekels. Empty means no limit; below 1 shekel or unreadable throws. */
function parseMaxPrice(input: string): number | null {
  if (!input.trim()) return null;
  const agorot = parseShekelsToAgorot(input);
  if (agorot === null || agorot < 100) {
    throw new Error('يرجى إدخال حد أعلى للسعر بشكل صحيح بالشيكل.');
  }
  return agorot;
}

/** Turns the form into the request; empty fields are left out. Throws when the price or the town is not valid. */
function buildSavedSearchPayload(draft: SavedSearchDraft) {
  if (draft.townSelectValue === OTHER_TOWN && !draft.area.trim()) {
    throw new Error('اكتب اسم المنطقة أو اختر كل المناطق.');
  }
  const maxPriceAgorot = parseMaxPrice(draft.maxPriceInput);
  return {
    labelAr: draft.labelAr.trim() || draft.queryText.trim() || undefined,
    queryText: draft.queryText.trim() || undefined,
    category: draft.category !== 'all' ? draft.category : undefined,
    area: draft.area.trim() || undefined,
    maxPriceAgorot: maxPriceAgorot ?? undefined,
  };
}

/** The "save this search" form. Active filters from the browse page fill it in. */
function useSavedSearchDraft(
  initialQuery: string,
  initialFilters?: { query?: string; category?: string; area?: string; maxPrice?: string },
) {
  const [labelAr, setLabelAr] = useState(initialQuery || initialFilters?.area || '');
  const [queryText, setQueryText] = useState(initialQuery);
  const [category, setCategory] = useState(initialFilters?.category || 'all');
  const [area, setArea] = useState(initialFilters?.area || '');
  const [isOtherArea, setIsOtherArea] = useState(false);
  const [maxPriceInput, setMaxPriceInput] = useState(initialFilters?.maxPrice || '');
  useEffect(() => {
    if (initialQuery) {
      setQueryText(initialQuery);
      setLabelAr((prev) => prev || initialQuery);
    }
  }, [initialQuery]);
  const selectTown = (value: string) => {
    if (value === OTHER_TOWN) {
      setIsOtherArea(true);
      setArea('');
      return;
    }
    setIsOtherArea(false);
    setArea(value);
  };
  const townSelectValue = isOtherArea || (area !== '' && !(TOWNS as readonly string[]).includes(area))
    ? OTHER_TOWN
    : area;
  const clear = () => {
    setLabelAr('');
    setQueryText('');
    setArea('');
    setIsOtherArea(false);
    setMaxPriceInput('');
    setCategory('all');
  };
  return {
    labelAr, setLabelAr, queryText, setQueryText, category, setCategory,
    area, setArea, isOtherArea, townSelectValue, selectTown, maxPriceInput, setMaxPriceInput, clear,
  };
}

export type SavedSearchForm = ReturnType<typeof useSavedSearchDraft>;

/** Saving a search, checking it for new matches, pausing it and deleting it. */
export function useSavedSearches(
  userId: string | null,
  initialQuery: string,
  initialFilters?: { query?: string; category?: string; area?: string; maxPrice?: string },
) {
  const qc = useQueryClient();
  const feedback = useActionFeedback();
  const draft = useSavedSearchDraft(initialQuery, initialFilters);
  const { data, isLoading } = useQuery({ queryKey: queryKeys.savedSearches(userId), queryFn: fetchSavedSearches });
  const invalidate = (...roots: string[]) => roots.forEach((root) => void qc.invalidateQueries({ queryKey: [root] }));
  const onError = (err: Error) => feedback.fail(err.message);
  const onListChanged = () => {
    feedback.clearError();
    invalidate('saved-searches');
  };

  const create = useMutation({
    mutationFn: () => createSavedSearchApi(buildSavedSearchPayload(draft)),
    onSuccess: () => {
      feedback.succeed('تم حفظ البحث بنجاح.');
      draft.clear();
      invalidate('saved-searches');
    },
    onError,
  });
  const check = useMutation({
    mutationFn: (id: string) => checkSavedSearchApi(id),
    onSuccess: (res) => {
      feedback.succeed(
        res.newMatchesCount > 0
          ? `تم العثور على ${res.newMatchesCount} تطابق جديد وإضافته للإشعارات.`
          : 'لا توجد تطابقات جديدة حالياً.',
      );
      invalidate('saved-searches', 'notifications', 'nav-counts');
    },
    onError,
  });
  const toggle = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => toggleSavedSearchApi(id, isActive),
    onSuccess: onListChanged,
    onError,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteSavedSearchApi(id), onSuccess: onListChanged, onError });
  return { draft, feedback, isLoading, searches: data?.items ?? [], create, check, toggle, remove };
}

export type SavedSearches = ReturnType<typeof useSavedSearches>;
