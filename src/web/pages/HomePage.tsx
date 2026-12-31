import { ActiveSearchChips, CatalogResults, CatalogSearchBar, CatalogSections } from '@web/components/listings/CatalogBrowse';
import { useCatalogBrowse } from '@web/components/listings/use-catalog-browse';

/** The browse page: search and filters, market sections and categories, then the card grid. */
export function HomePage() {
  const browse = useCatalogBrowse();
  return (
    <div className="space-y-cluster sm:space-y-section">
      <h1 className="sr-only">تصفّح الملابس</h1>
      <CatalogSearchBar browse={browse} />
      <CatalogSections browse={browse} />
      <ActiveSearchChips browse={browse} />
      <CatalogResults browse={browse} />
    </div>
  );
}
