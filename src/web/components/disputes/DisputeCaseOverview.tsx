import { Clock } from 'lucide-react';
import {
  DISPUTE_REASON_LABELS_AR,
  DISPUTE_REMEDY_LABELS_AR,
  DISPUTE_STATUS_LABELS_AR,
  REFUND_PROCESSING_LABELS_AR,
} from '@domain/disputes/rules';
import { isSafeEvidencePhotoUrl, type DisputeEvidenceItem } from '@shared/contracts/disputes';
import { ReturnTerms } from '@web/components/ReturnTerms';
import { Badge, Money } from '@web/components/ui';
import type { DisputeCaseDto, DisputeDetailResponse } from '@web/lib/disputes-api';
import { formatPalestineDateTime, shortReference } from '@web/lib/formatters';

type DisputeProps = { dispute: DisputeCaseDto };

/** Case title, the two parties and the disputed amount. */
export function CaseHeader({ dispute }: DisputeProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3.5">
      <div className="space-y-1">
        <h3 className="text-heading font-bold text-ink">
          {dispute.primaryTitleAr ?? (
            <>
              قضية{' '}
              <bdi dir="ltr" className="tabular-nums">
                {shortReference(dispute.id)}
              </bdi>
            </>
          )}
        </h3>
        <div className="text-caption text-ink-muted">
          المشتري: {dispute.buyerAlias ?? '-'} • البائع: {dispute.sellerDisplayName ?? '-'}
        </div>
      </div>
      <div className="space-y-1 text-end">
        <div className="text-subhead font-bold text-ink">
          المبلغ المتنازع عليه: <Money agorot={dispute.disputedAmountAgorot} showDecimals />
        </div>
        <Badge tone="brand">{DISPUTE_STATUS_LABELS_AR[dispute.status]}</Badge>
      </div>
    </div>
  );
}

/** The 48-hour reply deadline next to whether the seller's payout is on hold. */
export function CaseDeadlineAndHold({ dispute }: DisputeProps) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="rounded-tile bg-sunken p-3.5 text-caption">
        <div className="flex items-center gap-1.5 font-semibold text-ink">
          <Clock className="size-4 text-brand" aria-hidden="true" />
          <span>
            مهلة رد الطرف الآخر (
            <bdi dir="ltr" className="tabular-nums">
              48
            </bdi>{' '}
            ساعة)
          </span>
        </div>
        <div className="mt-1 text-ink-muted">تنتهي في: {formatPalestineDateTime(dispute.responseDueAt)}</div>
      </div>

      <div
        className={`rounded-tile p-3.5 text-caption ${
          dispute.holdActive ? 'bg-accent-soft text-accent' : 'bg-brand-soft text-brand'
        }`}
      >
        <div className="font-semibold">
          {dispute.holdActive
            ? 'تعليق التسوية نشط — المبلغ مستبعد من الدفعات الأسبوعية'
            : 'تم فك تعليق التسوية'}
        </div>
        <div className="mt-1">{REFUND_PROCESSING_LABELS_AR[dispute.refundProcessingStatus]}</div>
      </div>
    </div>
  );
}

export function DisputeEvidenceList({ evidence }: { evidence: DisputeEvidenceItem[] | undefined }) {
  const items = evidence ?? [];
  if (items.length === 0) return null;
  return (
    <ul className="list-none space-y-1 border-t border-line pt-2.5 p-0 text-caption text-ink">
      {items.map((ev, i) => (
        <li key={`${ev.kind}-${i}`}>
          <span className="font-semibold">{ev.labelAr}:</span>{' '}
          {ev.kind === 'photo_url' && isSafeEvidencePhotoUrl(ev.value) ? (
            <a href={ev.value} target="_blank" rel="noreferrer" className="underline">عرض المرفق</a>
          ) : (
            <bdi>{ev.value}</bdi>
          )}
        </li>
      ))}
    </ul>
  );
}

/** What the buyer complained about, with the order's return terms when the order is known. */
export function CaseClaim({ dispute, order }: DisputeProps & { order: DisputeDetailResponse['order'] | undefined }) {
  return (
    <div className="space-y-2 rounded-tile bg-sunken p-4 text-body">
      <div className="text-subhead font-semibold text-ink">
        السبب: {DISPUTE_REASON_LABELS_AR[dispute.reason]} • الحل المطلوب:{' '}
        {DISPUTE_REMEDY_LABELS_AR[dispute.requestedRemedy]}
      </div>
      <p className="text-body text-ink">{dispute.detailsAr}</p>
      <DisputeEvidenceList evidence={dispute.evidence} />
      {order ? (
        <div className="border-t border-line pt-2.5">
          <ReturnTerms
            channel={order.sellerChannel}
            returnPolicyCode={order.returnPolicyCode}
            returnWindowHours={order.returnWindowHours}
          />
        </div>
      ) : dispute.returnGuidanceAr ? (
        <p className="border-t border-line pt-2.5 text-caption text-ink-muted">{dispute.returnGuidanceAr}</p>
      ) : null}
    </div>
  );
}

/** The recorded decision, its reasons and the final appeal ruling, once staff have decided. */
export function CaseDecision({ dispute }: DisputeProps) {
  if (!dispute.decidedRemedy) return null;
  const refund = dispute.decidedRefundAgorot;
  return (
    <div className="space-y-1.5 rounded-tile bg-brand-soft p-4 text-caption">
      <div className="text-subhead font-bold text-brand">
        القرار المسجّل: {DISPUTE_REMEDY_LABELS_AR[dispute.decidedRemedy]}
        {refund != null && refund > 0 && (
          <>
            {' '}
            (<Money agorot={refund} showDecimals />)
          </>
        )}
      </div>
      {dispute.decisionSummaryAr && <p className="text-body text-ink">{dispute.decisionSummaryAr}</p>}
      {dispute.appealDecisionAr && (
        <div className="mt-2 border-t border-brand-line pt-2 text-body text-ink">
          <strong>قرار الاستئناف النهائي:</strong> {dispute.appealDecisionAr}
        </div>
      )}
    </div>
  );
}
