import { useEffect, useState, type FormEvent } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { rankByPreference } from '@domain/listings/preference';
import { CATALOG_PAGE_SIZE, fetchCatalogPage, type CatalogFilters } from '@web/components/listings/catalog-query';
import { queryKeys } from '@web/lib/query-keys';

export const DEFAULT_FILTERS: Omit<CatalogFilters, 'sellerId'> = {
  q: '',
  category: 'all',
  sellerChannel: 'all',
  condition: 'all',
  area: '',
  minPrice: '',
  maxPrice: '',
  minDiscountPct: 0,
  inspectedOnly: false,
  negotiableOnly: false,
};

/** True when anything narrows the catalog, so an empty result offers "clear" instead of "add the first item". */
export function hasActiveFilters(filters: CatalogFilters): boolean {
  return Object.entries(DEFAULT_FILTERS).some(([key, value]) => {
    const current = filters[key as keyof typeof DEFAULT_FILTERS];
    return typeof current === 'string' ? current.trim() !== value : current !== value;
  }) || filters.sellerId !== '';
}

function useCatalogPages(filters: CatalogFilters) {
  return useInfiniteQuery({
    queryKey: queryKeys.listings({ ...filters }),
    queryFn: ({ pageParam }) => fetchCatalogPage(filters, pageParam),
    initialPageParam: 0,
    placeholderData: keepPreviousData,
    getNextPageParam: (lastPage, pages) => {
      const loaded = pages.length * CATALOG_PAGE_SIZE;
      return loaded < lastPage.total ? loaded : undefined;
    },
  });
}

/** Typing searches after a short pause, so each key press does not start a request. */
function useDebouncedSearch(searchInput: string, q: string, apply: (q: string) => void) {
  useEffect(() => {
    if (searchInput.trim() === q.trim()) return;
    const timer = window.setTimeout(() => apply(searchInput), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, q, apply]);
}

/** Everything the browse page shows and changes: search text, filters, sort preference and the catalog pages. */
export function useCatalogBrowse() {
  const [searchParams, setSearchParams] = useSearchParams();
  // "?seller=<id>" comes from a shop name on a listing page: it shows that shop's deals only.
  const sellerId = searchParams.get('seller') ?? '';
  const [searchInput, setSearchInput] = useState('');
  const [filterState, setFilterState] = useState(DEFAULT_FILTERS);
  const [preferred, setPreferred] = useState('');
  const filters: CatalogFilters = { ...filterState, sellerId, sellerChannel: sellerId ? 'merchant' : filterState.sellerChannel };
  const updateFilters = (patch: Partial<CatalogFilters>) => setFilterState((prev) => ({ ...prev, ...patch }));
  const [applySearch] = useState(() => (q: string) => setFilterState((prev) => (prev.q === q ? prev : { ...prev, q })));
  useDebouncedSearch(searchInput, filterState.q, applySearch);

  const catalog = useCatalogPages(filters);
  const items = rankByPreference(catalog.data?.pages.flatMap((page) => page.items) ?? [], preferred);
  return {
    filters, filterState, sellerId, searchInput, preferred, catalog, items,
    total: catalog.data?.pages[0]?.total ?? 0,
    updateFilters, setPreferred,
    clearShop: () => setSearchParams({}),
    changeSearch: (value: string) => {
      setSearchInput(value);
      if (value === '') updateFilters({ q: '' });
    },
    submitSearch: (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const liveValue =
        event.currentTarget.querySelector<HTMLInputElement>('input[type="search"]')?.value ?? searchInput;
      setSearchInput(liveValue);
      updateFilters({ q: liveValue });
    },
    clearSearch: () => {
      setSearchInput('');
      updateFilters({ q: '' });
    },
    resetPanelFilters: () => {
      setPreferred('');
      setFilterState((prev) => ({ ...DEFAULT_FILTERS, q: prev.q, category: prev.category, sellerChannel: prev.sellerChannel }));
    },
    clearAll: () => {
      setSearchInput('');
      setFilterState(DEFAULT_FILTERS);
      setPreferred('');
      if (sellerId) setSearchParams({});
    },
  };
}

export type CatalogBrowse = ReturnType<typeof useCatalogBrowse>;
