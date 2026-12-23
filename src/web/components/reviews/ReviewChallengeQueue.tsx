import {
  REVIEW_CHALLENGE_CATEGORY_LABELS_AR,
  REVIEW_CHALLENGE_STATUS_LABELS_AR,
  type ReviewChallengeDecision,
} from '@domain/reviews/rules';
import { Badge, Button, Input } from '@web/components/ui';
import type { AdminReviewChallengeDto } from '@web/lib/review-api';

interface DecisionProps {
  note: string;
  onNoteChange: (note: string) => void;
  isResolving: boolean;
  onResolve: (decision: ReviewChallengeDecision) => void;
}

interface QueueProps {
  challenges: AdminReviewChallengeDto[] | undefined;
  resolutionNotes: Record<string, string>;
  onResolutionNoteChange: (challengeId: string, note: string) => void;
  isResolvingChallenge: boolean;
  onResolveChallenge: (challengeId: string, decision: ReviewChallengeDecision) => void;
}

/** Staff keep the review, hide only its comment, or remove it, with an optional note. */
function ChallengeDecision({ challengeId, note, onNoteChange, isResolving, onResolve }: DecisionProps & { challengeId: string }) {
  return (
    <div className="space-y-2.5 pt-1">
      <Input
        type="text"
        aria-label={`ملاحظة قرار الاعتراض ${challengeId}`}
        disabled={isResolving}
        value={note}
        onChange={(e) => onNoteChange(e.target.value)}
        placeholder="ملاحظة قرار المراجعة الإدارية..."
      />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={isResolving} onClick={() => onResolve('uphold_review')}>
          إبقاء التقييم
        </Button>
        <Button size="sm" variant="secondary" disabled={isResolving} onClick={() => onResolve('redact_comment')}>
          حجب التعليق فقط
        </Button>
        <Button size="sm" variant="danger" disabled={isResolving} onClick={() => onResolve('hide_review')}>
          إزالة التقييم
        </Button>
      </div>
    </div>
  );
}

function ChallengeCard({ challenge: ch, ...decision }: DecisionProps & { challenge: AdminReviewChallengeDto }) {
  return (
    <div className="space-y-2.5 rounded-tile bg-sunken p-4 text-caption">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-subhead font-bold text-ink">
          اعتراض من {ch.challengerDisplayName} ضد تقييم {ch.reviewerAlias} (
          <bdi dir="ltr" className="tabular-nums">
            {ch.overallRating} / 5
          </bdi>
          )
        </span>
        <Badge tone={ch.status === 'open' ? 'accent' : 'brand'}>{REVIEW_CHALLENGE_STATUS_LABELS_AR[ch.status]}</Badge>
      </div>
      <div className="text-ink-muted">
        التصنيف: {REVIEW_CHALLENGE_CATEGORY_LABELS_AR[ch.category]} — السبب: {ch.reasonAr}
      </div>
      {ch.commentAr && (
        <div className="rounded-control bg-surface p-2.5 text-body text-ink shadow-segment">نص التقييم: {ch.commentAr}</div>
      )}
      {ch.status === 'open' ? (
        <ChallengeDecision challengeId={ch.id} {...decision} />
      ) : (
        <div className="font-medium text-brand">ملاحظة القرار: {ch.resolutionNoteAr ?? '-'}</div>
      )}
    </div>
  );
}

/** Staff-only: open challenges against reviews, and the decision taken on closed ones. */
export function ReviewChallengeQueue({ challenges, resolutionNotes, onResolutionNoteChange, isResolvingChallenge, onResolveChallenge }: QueueProps) {
  return (
    <div className="space-y-3 border-t border-line pt-4">
      <h3 className="m-0 text-subhead font-bold text-ink">مراجعة اعتراضات التقييمات</h3>
      {!challenges || challenges.length === 0 ? (
        <p className="m-0 text-caption text-ink-muted">لا توجد اعتراضات مسجّلة حالياً.</p>
      ) : (
        <div className="space-y-3">
          {challenges.map((ch) => (
            <ChallengeCard
              key={ch.id}
              challenge={ch}
              note={resolutionNotes[ch.id] ?? ''}
              onNoteChange={(note) => onResolutionNoteChange(ch.id, note)}
              isResolving={isResolvingChallenge}
              onResolve={(decision) => onResolveChallenge(ch.id, decision)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
