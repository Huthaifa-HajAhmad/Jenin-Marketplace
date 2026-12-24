import type { ListingType, SellerChannel, ServiceMode } from '@domain/pricing/fees';
import type { DraftPatch, ListingDraft } from '@web/components/listings/create/listing-draft';
import { Segmented } from '@web/components/ui';

const pct = (value: string) => <bdi dir="ltr" className="tabular-nums">{value}</bdi>;

const PURPOSE_OPTIONS = [
  { value: 'sale', label: 'للبيع' },
  { value: 'donation', label: 'للتبرع' },
] as const;

const SERVICE_OPTIONS = [
  { value: 'self', label: <>بيع بنفسك · عمولة&nbsp;{pct('5%')}</> },
  { value: 'managed', label: <>خلّيها علينا · عمولة&nbsp;{pct('20%')}</> },
] as const;

/** What the seller gets for the commission. */
const SERVICE_NOTES: Record<ServiceMode, string> = {
  self: 'تصوّر القطعة وتتابع البيع بنفسك. تُخصم العمولة من السعر عند البيع فقط.',
  managed: 'نستلم القطعة ونصوّرها ونفحصها ونسلّمها عنك. تُخصم العمولة من السعر عند البيع فقط، والفحص مشمول.',
};

function ChannelField({ draft, patch }: { draft: ListingDraft; patch: DraftPatch }) {
  return (
    <div className="space-y-2">
      <p className="text-subhead font-medium text-ink">انشر هذه القطعة بصفتك</p>
      <Segmented<SellerChannel>
        label="انشر هذه القطعة بصفتك"
        fullWidth
        value={draft.sellerChannel}
        onChange={(sellerChannel) => patch({ sellerChannel })}
        options={[
          { value: 'personal', label: 'قطعة شخصية' },
          { value: 'merchant', label: <>مخزون المحل · خصم&nbsp;{pct('15%')} فأكثر</> },
        ]}
      />
    </div>
  );
}

/** Channel (shops only), purpose and selling method: one segmented style for all three. */
export function ListingTypeFields({
  draft,
  patch,
  isShop,
}: {
  draft: ListingDraft;
  patch: DraftPatch;
  /** An approved shop may list personal items or shop stock. */
  isShop: boolean;
}) {
  return (
    <div className="space-y-4">
      {isShop && <ChannelField draft={draft} patch={patch} />}

      <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-subhead font-medium text-ink">الغرض</p>
          <Segmented<ListingType>
            label="الغرض"
            fullWidth
            options={PURPOSE_OPTIONS}
            value={draft.listingType}
            onChange={(listingType) => patch(listingType === 'donation' ? { listingType, serviceMode: 'self' } : { listingType })}
          />
        </div>
        {draft.listingType === 'sale' && (
          <div className="space-y-2">
            <p className="text-subhead font-medium text-ink">طريقة البيع</p>
            <Segmented<ServiceMode>
              label="طريقة البيع"
              fullWidth
              options={SERVICE_OPTIONS}
              value={draft.serviceMode}
              onChange={(serviceMode) => patch({ serviceMode })}
            />
            <p className="text-caption text-ink-muted">{SERVICE_NOTES[draft.serviceMode]}</p>
          </div>
        )}
      </div>
    </div>
  );
}
