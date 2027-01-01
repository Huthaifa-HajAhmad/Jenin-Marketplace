import { ActiveSearchChips, CatalogResults, CatalogSearchBar, CatalogSections } from '@web/components/listings/CatalogBrowse';
import { useCatalogBrowse } from '@web/components/listings/use-catalog-browse';

/** The browse page: search and filters, market sections and categories, then the card grid. */
export function HomePage() {
  const browse = useCatalogBrowse();
  return (
    <div className="space-y-cluster sm:space-y-section">
      <h1 className="sr-only">تصفّح الملابس</h1>
      <div className="-mx-shell -mt-cluster bg-brand px-shell pt-tight pb-cluster sm:-mx-cluster sm:-mt-section sm:px-cluster lg:-mt-section-lg min-[72rem]:rounded-b-card">
        <CatalogSearchBar browse={browse} />
      </div>
      <CatalogSections browse={browse} />
      <ActiveSearchChips browse={browse} />
      <CatalogResults browse={browse} />
    </div>
  );
}
