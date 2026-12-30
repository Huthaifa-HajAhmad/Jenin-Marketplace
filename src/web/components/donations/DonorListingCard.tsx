import type { ReactNode } from 'react';
import { CheckCircle2, PackageCheck, RotateCcw, XCircle } from 'lucide-react';
import { DONATION_FULFILLMENT_LABELS_AR, DONATION_STATUS_LABELS_AR } from '@domain/donations/rules';
import { Badge, Button, Card, Input, Money } from '@web/components/ui';
import type { DonorOwnListingDto } from '@web/lib/donation-api';
import { formatPalestineDateTime } from '@web/lib/formatters';

type IncomingRequest = DonorOwnListingDto['requests'][number];

const RESERVATION_STATE_AR: Record<DonorOwnListingDto['reservationState'], string> = {
  pending_review: 'قيد المراجعة',
  open: 'متاح للطلبات',
  reserved: 'محجوز لمستفيد واحد',
  completed: 'تم التسليم',
  closed: 'مغلق',
};

/** What the donor can do with one request, plus the notes typed for it. */
export interface DonorRequestActions {
  isMutating: boolean;
  donorNotes: Record<string, string>;
  handoverNotes: Record<string, string>;
  setDonorNote: (requestId: string, note: string) => void;
  setHandoverNote: (requestId: string, note: string) => void;
  onSelectRecipient: (requestId: string) => void;
  onDeclineRequest: (requestId: string) => void;
  onCompleteHandover: (requestId: string) => void;
  onReleaseReservation: (requestId: string) => void;
}

/** When a request was reserved and handed over, if it got that far. Shared with the requester's view. */
export function DonationDates({ reservedAt, completedAt }: { reservedAt: string | null; completedAt: string | null }) {
  if (!reservedAt && !completedAt) return null;
  return (
    <div className="flex flex-wrap gap-3 text-ink-muted">
      {reservedAt && <span>تاريخ الحجز: {formatPalestineDateTime(reservedAt)}</span>}
      {completedAt && <span>تاريخ التسليم: {formatPalestineDateTime(completedAt)}</span>}
    </div>
  );
}

function RequestDetails({ req }: { req: IncomingRequest }) {
  return (
    <div className="space-y-1 text-caption text-ink">
      <div>
        طريقة الاستلام: {DONATION_FULFILLMENT_LABELS_AR[req.fulfillmentMethod]}
        {req.deliveryFeeAgorot > 0 && (
          <>
            {' '}
            — أجرة التوصيل: <Money agorot={req.deliveryFeeAgorot} />
          </>
        )}
      </div>
      {req.deliveryArea && <div className="text-ink-muted">منطقة التوصيل: {req.deliveryArea}</div>}
      {req.noteAr && <div className="text-ink-muted">ملاحظة مقدّم الطلب: {req.noteAr}</div>}
      {req.donorNoteAr && <div className="text-donation">ملاحظتك للمستفيد: {req.donorNoteAr}</div>}
      {req.handoverNoteAr && <div className="text-brand">ملاحظة التسليم: {req.handoverNoteAr}</div>}
      <DonationDates reservedAt={req.reservedAt} completedAt={req.completedAt} />
    </div>
  );
}

/** A note box above two small buttons, used for both "choose recipient" and "confirm handover". */
function NoteAndButtons({ label, placeholder, value, onChange, children }: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2.5 pt-1">
      <Input type="text" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function PendingActions({ req, actions: a }: { req: IncomingRequest; actions: DonorRequestActions }) {
  return (
    <NoteAndButtons
      label={`ملاحظة تنسيق لطلب ${req.requesterAlias}`}
      placeholder="ملاحظة تنسيق خاصة للمستلم المختار (اختيارية)..."
      value={a.donorNotes[req.id] ?? ''}
      onChange={(note) => a.setDonorNote(req.id, note)}
    >
      <Button size="sm" variant="primary" disabled={a.isMutating} onClick={() => a.onSelectRecipient(req.id)}>
        <CheckCircle2 className="size-4" aria-hidden="true" />
        <span>اختيار وحجز سري</span>
      </Button>
      <Button size="sm" variant="secondary" disabled={a.isMutating} onClick={() => a.onDeclineRequest(req.id)}>
        <XCircle className="size-4" aria-hidden="true" />
        <span>اعتذار</span>
      </Button>
    </NoteAndButtons>
  );
}

function SelectedActions({ req, actions: a }: { req: IncomingRequest; actions: DonorRequestActions }) {
  return (
    <NoteAndButtons
      label={`ملاحظة تأكيد التسليم لطلب ${req.requesterAlias}`}
      placeholder="ملاحظة تأكيد التسليم (اختيارية)..."
      value={a.handoverNotes[req.id] ?? ''}
      onChange={(note) => a.setHandoverNote(req.id, note)}
    >
      <Button size="sm" variant="primary" disabled={a.isMutating} onClick={() => a.onCompleteHandover(req.id)}>
        <PackageCheck className="size-4" aria-hidden="true" />
        <span>تأكيد التسليم وإغلاق التبرع</span>
      </Button>
      <Button size="sm" variant="secondary" disabled={a.isMutating} onClick={() => a.onReleaseReservation(req.id)}>
        <RotateCcw className="size-4" aria-hidden="true" />
        <span>فك الحجز</span>
      </Button>
    </NoteAndButtons>
  );
}

function IncomingRequestRow({ req, listingOpen, highlighted, actions }: {
  req: IncomingRequest;
  listingOpen: boolean;
  highlighted?: boolean;
  actions: DonorRequestActions;
}) {
  return (
    <div
      id={`donation-request-${req.id}`}
      className={`space-y-2.5 rounded-tile bg-sunken p-3.5${highlighted ? ' ring-2 ring-donation' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-subhead font-semibold text-ink">
          {req.requesterAlias} <span className="text-caption font-normal text-ink-muted">({req.requesterArea})</span>
        </div>
        <Badge tone={req.status === 'completed' ? 'brand' : 'donation'}>{DONATION_STATUS_LABELS_AR[req.status]}</Badge>
      </div>
      <RequestDetails req={req} />
      {req.status === 'pending' && listingOpen && <PendingActions req={req} actions={actions} />}
      {req.status === 'selected' && <SelectedActions req={req} actions={actions} />}
    </div>
  );
}

/** One of the donor's items with every private request for it. */
export function DonorListingCard({ listing, actions, highlightRequestId }: {
  listing: DonorOwnListingDto;
  actions: DonorRequestActions;
  highlightRequestId?: string | null;
}) {
  return (
    <Card as="article" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          {listing.thumbUrl && <img src={listing.thumbUrl} alt={listing.titleAr} className="size-16 shrink-0 rounded-tile object-cover" />}
          <div className="space-y-1">
            <h3 className="text-subhead font-bold text-ink">{listing.titleAr}</h3>
            <p className="text-caption text-ink-muted">
              المقاس:{' '}
              <bdi dir="ltr" className="tabular-nums">
                {listing.sizeLabel}
              </bdi>{' '}
              • {listing.colorAr} • {listing.area}
            </p>
          </div>
        </div>
        <Badge tone={listing.reservationState === 'completed' ? 'brand' : 'donation'}>
          {RESERVATION_STATE_AR[listing.reservationState]}
        </Badge>
      </div>
      {listing.requests.length === 0 ? (
        <p className="text-caption text-ink-muted">لا توجد طلبات واردة لهذه القطعة بعد.</p>
      ) : (
        <div className="space-y-3">
          {listing.requests.map((req) => (
            <IncomingRequestRow
              key={req.id}
              req={req}
              listingOpen={listing.reservationState === 'open'}
              highlighted={highlightRequestId === req.id}
              actions={actions}
            />
          ))}
        </div>
      )}
    </Card>
  );
}
