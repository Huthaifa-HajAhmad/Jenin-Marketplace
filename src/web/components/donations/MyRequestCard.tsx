import { DONATION_FULFILLMENT_LABELS_AR, DONATION_STATUS_LABELS_AR } from '@domain/donations/rules';
import { DonationDates } from '@web/components/donations/DonorListingCard';
import { Badge, Button, Card, Money } from '@web/components/ui';
import type { RequesterOwnRequestDto } from '@web/lib/donation-api';

function RequestHeader({ req }: { req: RequesterOwnRequestDto }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        {req.listingThumbUrl && (
          <img src={req.listingThumbUrl} alt={req.listingTitleAr} className="size-16 shrink-0 rounded-tile object-cover" />
        )}
        <div className="space-y-1">
          <h3 className="text-subhead font-bold text-ink">{req.listingTitleAr}</h3>
          <p className="text-caption text-ink-muted">
            المقاس:{' '}
            <bdi dir="ltr" className="tabular-nums">
              {req.listingSizeLabel}
            </bdi>{' '}
            • {req.listingColorAr} • {req.listingArea} • المتبرع: {req.donorAlias}
          </p>
        </div>
      </div>
      <Badge tone={req.status === 'completed' ? 'brand' : 'donation'}>{DONATION_STATUS_LABELS_AR[req.status]}</Badge>
    </div>
  );
}

/** One request the user sent: the item, its status, the donor's notes and a cancel button while open. */
export function MyRequestCard({ req, highlighted, isMutating, onCancel }: {
  req: RequesterOwnRequestDto;
  highlighted?: boolean;
  isMutating: boolean;
  onCancel: () => void;
}) {
  return (
    <Card as="article" id={`donation-request-${req.id}`} className={highlighted ? 'space-y-3 ring-2 ring-donation' : 'space-y-3'}>
      <RequestHeader req={req} />
      <div className="space-y-1 text-caption text-ink">
        <div>
          سعر القطعة: <Money agorot={0} /> • العمولة: <Money agorot={0} /> •{' '}
          {DONATION_FULFILLMENT_LABELS_AR[req.fulfillmentMethod]}
          {req.deliveryFeeAgorot > 0 && (
            <>
              {' '}
              (<Money agorot={req.deliveryFeeAgorot} />)
            </>
          )}
        </div>
        {req.deliveryArea && <div className="text-ink-muted">منطقة التوصيل: {req.deliveryArea}</div>}
        {req.deliveryLandmark && <div className="text-ink-muted">العنوان / المعلم (سري): {req.deliveryLandmark}</div>}
        {req.deliveryPhone && (
          <div className="text-ink-muted">
            هاتف التوصيل (سري): <bdi dir="ltr" className="tabular-nums">{req.deliveryPhone}</bdi>
          </div>
        )}
        <DonationDates reservedAt={req.reservedAt} completedAt={req.completedAt} />
      </div>
      {req.donorNoteAr && (
        <p className="rounded-tile bg-donation-soft p-3 text-caption text-donation">ملاحظة المتبرع للتسليم: {req.donorNoteAr}</p>
      )}
      {req.handoverNoteAr && (
        <p className="rounded-tile bg-brand-soft p-3 text-caption text-brand">ملاحظة التسليم: {req.handoverNoteAr}</p>
      )}
      {(req.status === 'pending' || req.status === 'selected') && (
        <Button variant="secondary" size="sm" disabled={isMutating} onClick={onCancel}>
          إلغاء الطلب
        </Button>
      )}
    </Card>
  );
}
