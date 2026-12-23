import { BUYER_RELIABILITY_LABELS_AR } from '@domain/reviews/rules';
import type { MyReviewOrderDto, PrivateBuyerFeedbackResponse } from '@web/lib/review-api';

type MyReview = NonNullable<MyReviewOrderDto['myReview']>;

/** The seller's own private rating of the buyer on this order. */
export function SellerPrivateReview({ buyerAlias, review }: { buyerAlias: string; review: MyReview }) {
  return (
    <div className="space-y-1.5 rounded-tile bg-sunken p-4 text-caption">
      <div className="text-subhead font-semibold text-ink">تقييمك الداخلي للمشتري ({buyerAlias})</div>
      <div className="text-ink">
        الالتزام: {review.buyerReliabilityTag ? BUYER_RELIABILITY_LABELS_AR[review.buyerReliabilityTag] : '-'}
      </div>
      <div className="text-ink-muted">
        {review.countsAgainstReliability
          ? 'مُحتسب ضمن سجل التأخير أو الرفض غير المبرّر'
          : 'لا يؤثر سلباً على سجل المشتري'}
      </div>
      {review.subjectiveNoteAr && <div className="text-ink">الملاحظة الداخلية: {review.subjectiveNoteAr}</div>}
    </div>
  );
}

const COUNT_TILES: ReadonlyArray<{
  label: string;
  tone: string;
  count: 'reliablePickupCount' | 'justifiedReturnCount' | 'unjustifiedRefusalCount' | 'penalizedIncidentCount';
}> = [
  { label: 'استلام موثوق', tone: 'text-brand', count: 'reliablePickupCount' },
  { label: 'إرجاع مبرّر', tone: 'text-ink', count: 'justifiedReturnCount' },
  { label: 'رفض غير مبرّر', tone: 'text-accent', count: 'unjustifiedRefusalCount' },
  { label: 'حالات مؤثرة', tone: 'text-danger', count: 'penalizedIncidentCount' },
];

function ReliabilityRecords({ records }: { records: PrivateBuyerFeedbackResponse['documentedReliability']['records'] }) {
  if (records.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className="text-caption font-semibold text-ink">سجل الالتزام الموثّق</div>
      {records.map((rec) => (
        <div key={rec.id} className="flex flex-wrap justify-between gap-2 rounded-control bg-surface p-2.5 text-caption shadow-segment">
          <span className="font-semibold text-ink">{rec.sellerAlias}</span>
          <span className="text-ink-muted">
            {rec.buyerReliabilityTag ? BUYER_RELIABILITY_LABELS_AR[rec.buyerReliabilityTag] : '-'}
          </span>
        </div>
      ))}
    </div>
  );
}

function PrivateNotes({ feedback }: { feedback: PrivateBuyerFeedbackResponse['subjectiveFeedback'] }) {
  if (feedback.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className="text-caption font-semibold text-ink">الملاحظات الداخلية</div>
      {feedback.map((fb) => (
        <div key={fb.id} className="space-y-1 rounded-control bg-surface p-2.5 text-caption shadow-segment">
          <div className="flex justify-between gap-2">
            <span className="font-semibold text-ink">{fb.sellerAlias}</span>
            <bdi dir="ltr" className="font-semibold tabular-nums text-brand">
              {fb.overallRating} / 5
            </bdi>
          </div>
          {fb.subjectiveNoteAr && <div className="text-ink">{fb.subjectiveNoteAr}</div>}
        </div>
      ))}
    </div>
  );
}

/** Staff-only: a buyer's private reliability counts, documented records and sellers' private notes. */
export function PrivateBuyerRecord({ data }: { data: PrivateBuyerFeedbackResponse }) {
  const reliability = data.documentedReliability;
  return (
    <div className="space-y-3 rounded-tile bg-sunken p-4">
      <div className="text-subhead font-bold text-ink">
        السجل الداخلي للمشتري: {data.buyer.aliasName} ({data.buyer.area})
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {COUNT_TILES.map((tile) => (
          <div key={tile.count} className="rounded-control bg-surface p-3 shadow-segment">
            <div className="text-caption text-ink-muted">{tile.label}</div>
            <div className={`mt-0.5 text-subhead font-bold ${tile.tone}`}>
              <bdi dir="ltr" className="tabular-nums">
                {reliability[tile.count]}
              </bdi>
            </div>
          </div>
        ))}
      </div>
      <ReliabilityRecords records={reliability.records} />
      <PrivateNotes feedback={data.subjectiveFeedback} />
    </div>
  );
}
