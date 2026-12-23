import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EyeOff, Search } from 'lucide-react';
import type { ReviewChallengeDecision } from '@domain/reviews/rules';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { PrivateBuyerRecord } from '@web/components/reviews/PrivateBuyerRecord';
import { ReviewChallengeQueue } from '@web/components/reviews/ReviewChallengeQueue';
import { Badge, Button, Card, Field, Input } from '@web/components/ui';
import { searchAdminBuyers, type AdminBuyerSearchItem } from '@web/lib/admin-api';
import { queryKeys } from '@web/lib/query-keys';
import {
  fetchAdminReviewChallenges,
  fetchPrivateBuyerFeedback,
  resolveAdminReviewChallengeApi,
} from '@web/lib/review-api';
import { useActionFeedback } from '@web/lib/use-action-feedback';
import { useDebouncedValue } from '@web/lib/use-debounced-value';

function BuyerResults({
  items,
  selectedId,
  onSelect,
}: {
  items: AdminBuyerSearchItem[];
  selectedId: string | null;
  onSelect: (buyer: AdminBuyerSearchItem) => void;
}) {
  if (items.length === 0) {
    return <p className="text-caption text-ink-muted">لا توجد حسابات مطابقة.</p>;
  }
  return (
    <ul className="list-none divide-y divide-line overflow-hidden rounded-tile bg-sunken p-0">
      {items.map((buyer) => (
        <li key={buyer.id}>
          <button
            type="button"
            aria-pressed={selectedId === buyer.id}
            onClick={() => onSelect(buyer)}
            className={`flex min-h-11 w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-start text-caption transition-colors ${
              selectedId === buyer.id ? 'bg-surface font-semibold text-ink shadow-segment' : 'text-ink hover:bg-line/50'
            }`}
          >
            <span className="font-semibold">
              {buyer.aliasName} — {buyer.area}
            </span>
            <bdi dir="ltr" className="tabular-nums text-ink-muted">
              {buyer.phoneMasked}
            </bdi>
          </button>
        </li>
      ))}
    </ul>
  );
}

function BuyerRecordLookup({ userId }: { userId: string | null }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<AdminBuyerSearchItem | null>(null);
  const trimmed = useDebouncedValue(query.trim());

  const search = useQuery({
    queryKey: queryKeys.adminBuyerSearch(trimmed),
    queryFn: () => searchAdminBuyers(trimmed),
    enabled: trimmed.length >= 2,
  });

  const privateBuyer = useQuery({
    queryKey: queryKeys.privateBuyerFeedback(userId, selected?.id ?? ''),
    queryFn: () => fetchPrivateBuyerFeedback(selected!.id),
    enabled: Boolean(selected?.id),
  });

  return (
    <div className="space-y-3">
      <div className="max-w-md">
        <Field label="بحث عن مشتري بالاسم أو الهاتف">
          {(control) => (
            <div className="relative">
              <Input
                {...control}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="الاسم أو جزء من رقم الهاتف"
                className="pe-10"
              />
              <Search aria-hidden="true" className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
            </div>
          )}
        </Field>
      </div>
      {search.isError && <ErrorBanner message={search.error.message} />}
      {trimmed.length >= 2 && search.data && (
        <BuyerResults items={search.data.items} selectedId={selected?.id ?? null} onSelect={setSelected} />
      )}
      {selected && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-caption font-medium text-ink-muted">
              المشتري المختار: {selected.aliasName} ({selected.area})
            </span>
            <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
              مسح الاختيار
            </Button>
          </div>
          {privateBuyer.isError && <ErrorBanner message={privateBuyer.error.message} />}
          {privateBuyer.data && <PrivateBuyerRecord data={privateBuyer.data} />}
        </div>
      )}
    </div>
  );
}

/** Staff-only: find a buyer's private reliability record by name or phone and decide review challenges. */
export function ReviewModerationSection({ userId }: { userId: string | null }) {
  const qc = useQueryClient();
  const feedback = useActionFeedback();
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});

  const challenges = useQuery({
    queryKey: [...queryKeys.adminReviewChallenges(), userId],
    queryFn: fetchAdminReviewChallenges,
  });

  const resolve = useMutation({
    mutationFn: ({ challengeId, decision }: { challengeId: string; decision: ReviewChallengeDecision }) =>
      resolveAdminReviewChallengeApi(challengeId, {
        decision,
        resolutionNoteAr: resolutionNotes[challengeId]?.trim() || 'تمت المراجعة الإدارية للطلب والتقييم.',
      }),
    onSuccess: () => {
      feedback.succeed('تم حفظ قرار المراجعة الإدارية للاعتراض.');
      for (const root of ['admin-review-challenges', 'seller-reviews', 'reviews-mine']) {
        void qc.invalidateQueries({ queryKey: [root] });
      }
    },
    onError: (err: Error) => feedback.fail(err.message),
  });

  return (
    <Card id="queue-reviews" aria-labelledby="queue-reviews-title" className="scroll-mt-28 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <EyeOff className="size-5 shrink-0 text-brand" aria-hidden="true" />
          <h2 id="queue-reviews-title" className="text-heading font-semibold text-ink">
            سجل المشترين واعتراضات التقييمات
          </h2>
        </div>
        <Badge tone="neutral">داخلي</Badge>
      </div>
      {feedback.notice && <NoticeBanner>{feedback.notice}</NoticeBanner>}
      <ErrorBanner message={feedback.errorMsg ?? (challenges.isError ? challenges.error.message : undefined)} />
      <BuyerRecordLookup userId={userId} />
      <ReviewChallengeQueue
        challenges={challenges.data?.items}
        resolutionNotes={resolutionNotes}
        onResolutionNoteChange={(id, note) => setResolutionNotes((prev) => ({ ...prev, [id]: note }))}
        isResolvingChallenge={resolve.isPending}
        onResolveChallenge={(challengeId, decision) => resolve.mutate({ challengeId, decision })}
      />
    </Card>
  );
}
