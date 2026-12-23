import { useEffect, useRef, useState, type FormEvent } from 'react';
import { infiniteQueryOptions, keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { rankByPreference } from '@domain/listings/preference';
import { DEFAULT_FILTERS, filtersFromAddress, filtersToAddress, type FilterState } from '@web/components/listings/catalog-address';
import {
  CATALOG_PAGE_SIZE,
  fetchCatalogPage,
  hasInvalidPriceRange,
  type CatalogFilters,
} from '@web/components/listings/catalog-query';
import { queryKeys } from '@web/lib/query-keys';

/** True when any filter narrows the catalog; sorting alone never counts as a filter. */
export function hasActiveFilters(filters: CatalogFilters): boolean {
  return Object.entries(DEFAULT_FILTERS).some(([key, value]) => {
    if (key === 'sort') return false;
    const current = filters[key as keyof typeof DEFAULT_FILTERS];
    return typeof current === 'string' ? current.trim() !== value : current !== value;
  }) || filters.sellerId !== '';
}

/** The catalog request, shared by the browse page and the early load of the home page. */
export function catalogPagesOptions(filters: CatalogFilters) {
  return infiniteQueryOptions({
    queryKey: queryKeys.listings({ ...filters }),
    queryFn: ({ pageParam }) => fetchCatalogPage(filters, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => {
      const loaded = pages.length * CATALOG_PAGE_SIZE;
      return loaded < lastPage.total ? loaded : undefined;
    },
  });
}

function useCatalogPages(filters: CatalogFilters, enabled: boolean) {
  return useInfiniteQuery({ ...catalogPagesOptions(filters), enabled, placeholderData: keepPreviousData });
}

function useEmptyMarketCheck(active: boolean, total: number, isSuccess: boolean, priceRangeInvalid: boolean) {
  const qc = useQueryClient();
  const cached = qc.getQueryData<{ pages: Array<{ total: number }> }>(
    queryKeys.listings({ ...DEFAULT_FILTERS, sellerId: '' }),
  );
  // Only a cached "there are items" is trusted: an empty market may have items by now.
  const cachedTotal = cached?.pages[0]?.total || undefined;
  const shouldProbe = active && !priceRangeInvalid && isSuccess && total === 0 && cachedTotal === undefined;
  const probe = useQuery({
    queryKey: queryKeys.listings({ marketProbe: true }),
    queryFn: () => fetchCatalogPage({ ...DEFAULT_FILTERS, sellerId: '' }, 0, 1),
    enabled: shouldProbe,
    staleTime: 30_000,
  });
  const marketTotal = cachedTotal ?? probe.data?.total;
  // When the check itself fails, offering to clear the filters is the harmless guess.
  return {
    isCheckingMarket: shouldProbe && probe.isLoading,
    canClearToRevealItems: active && (probe.isError || (marketTotal ?? 0) > 0),
  };
}

/** Typing searches after a short pause, so each key press does not start a request. */
function useDebouncedSearch(searchInput: string, q: string, apply: (q: string) => void) {
  useEffect(() => {
    if (searchInput.trim() === q.trim()) return;
    const timer = window.setTimeout(() => apply(searchInput), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, q, apply]);
}

/**
 * Keeps the filters and the page address the same, so Back, reload and a shared link all bring
 * the filters back. A visit to a new address (a link or the Back button) is read from it once;
 * after that, every change is written to it without adding a step to the Back button.
 */
function useFiltersInAddress(sellerId: string) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { key } = useLocation();
  const navigationType = useNavigationType();
  const [filterState, setFilterState] = useState<FilterState>(() => filtersFromAddress(searchParams));
  const [searchInput, setSearchInput] = useState(filterState.q);
  const seenKey = useRef(key);

  useEffect(() => {
    const isNewVisit = seenKey.current !== key && navigationType !== 'REPLACE';
    seenKey.current = key;
    const inAddress = filtersFromAddress(searchParams);
    if (isNewVisit) {
      setFilterState(inAddress);
      setSearchInput(inAddress.q);
      return;
    }
    const wanted = filtersToAddress(filterState, sellerId);
    if (wanted.toString() !== filtersToAddress(inAddress, sellerId).toString()) setSearchParams(wanted, { replace: true });
  }, [key, navigationType, searchParams, setSearchParams, filterState, sellerId]);

  return { filterState, setFilterState, searchInput, setSearchInput, setSearchParams };
}

/** Everything the browse page shows and changes: search text, filters, sort preference and the catalog pages. */
export function useCatalogBrowse() {
  // "?seller=<id>" comes from a shop name on a listing page: it shows that shop's deals only.
  const sellerId = useSearchParams()[0].get('seller') ?? '';
  const { filterState, setFilterState, searchInput, setSearchInput, setSearchParams } = useFiltersInAddress(sellerId);
  const [preferred, setPreferred] = useState('');
  const filters: CatalogFilters = { ...filterState, sellerId, sellerChannel: sellerId ? 'merchant' : filterState.sellerChannel };
  const updateFilters = (patch: Partial<CatalogFilters>) => setFilterState((prev) => ({ ...prev, ...patch }));
  const [applySearch] = useState(() => (q: string) => setFilterState((prev) => (prev.q === q ? prev : { ...prev, q })));
  useDebouncedSearch(searchInput, filterState.q, applySearch);

  const priceRangeInvalid = hasInvalidPriceRange(filters);
  const catalog = useCatalogPages(filters, !priceRangeInvalid);
  const total = catalog.data?.pages[0]?.total ?? 0;
  const activeFilters = hasActiveFilters(filters);
  const { isCheckingMarket, canClearToRevealItems } = useEmptyMarketCheck(
    activeFilters,
    total,
    catalog.isSuccess,
    priceRangeInvalid,
  );
  const loaded = priceRangeInvalid ? [] : (catalog.data?.pages.flatMap((page) => page.items) ?? []);
  // The category preference only reorders the default list; a chosen price order stays exact.
  const items = filters.sort === 'newest' ? rankByPreference(loaded, preferred) : loaded;
  return {
    filters, filterState, sellerId, searchInput, preferred, catalog, items,
    total, priceRangeInvalid, isCheckingMarket, canClearToRevealItems,
    updateFilters, setPreferred,
    clearShop: () => setSearchParams(filtersToAddress(filterState, '')),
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
