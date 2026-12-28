import { MessageSquare } from 'lucide-react';
import { DISPUTE_REMEDY_LABELS_AR, type DisputeRemedy } from '@domain/disputes/rules';
import { DisputeEvidenceList } from '@web/components/disputes/DisputeCaseOverview';
import { RefundAmountInput, RemedyOptions } from '@web/components/disputes/RemedyFields';
import type { AppealDraft, ResponseDraft } from '@web/components/disputes/use-party-actions';
import { Button, Field, Money, Select, Textarea } from '@web/components/ui';
import type { DisputeResponseDto } from '@web/lib/disputes-api';
import { formatPalestineDateTime } from '@web/lib/formatters';

const AUTHOR_ROLE_LABELS_AR: Record<DisputeResponseDto['authorRole'], string> = {
  buyer: 'المشتري',
  seller: 'البائع',
  staff: 'الإدارة',
};

function ResponseItem({ response: r }: { response: DisputeResponseDto }) {
  return (
    <div className="space-y-1.5 rounded-tile bg-sunken p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted">
        <span className="font-semibold text-ink">
          {r.authorAlias} ({AUTHOR_ROLE_LABELS_AR[r.authorRole]})
        </span>
        <span>{formatPalestineDateTime(r.createdAt)}</span>
      </div>
      <p className="text-body text-ink">{r.bodyAr}</p>
      <DisputeEvidenceList evidence={r.evidence} />
      {r.kind === 'agreement_proposal' && r.proposedRemedy && (
        <div className="text-caption font-semibold text-brand">
          مقترح اتفاق ودي: {DISPUTE_REMEDY_LABELS_AR[r.proposedRemedy]}
          {r.proposedAmountAgorot != null && r.proposedAmountAgorot > 0 && (
            <>
              {' '}
              • <Money agorot={r.proposedAmountAgorot} showDecimals />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Every reply, piece of evidence and settlement proposal on the case, oldest first. */
export function ResponseTimeline({ responses }: { responses: DisputeResponseDto[] | undefined }) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-1.5 text-subhead font-bold text-ink">
        <MessageSquare className="size-4 text-brand" aria-hidden="true" />
        <span>
          سجل الردود والأدلة (
          <bdi dir="ltr" className="tabular-nums">
            {responses?.length ?? 0}
          </bdi>
          )
        </span>
      </div>
      {responses?.length === 0 ? (
        <p className="text-caption text-ink-muted">لا توجد ردود مسجلة بعد.</p>
      ) : (
        <div className="space-y-2">
          {responses?.map((r) => <ResponseItem key={r.id} response={r} />)}
        </div>
      )}
    </div>
  );
}

/** Offers to record the other side's latest settlement proposal as agreed. */
export function AcceptAgreementBar({ onAccept, pending }: { onAccept: () => void; pending: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-tile bg-brand-soft p-3.5 text-caption text-ink">
      <span>يوجد مقترح اتفاق ودي من الطرف الآخر. هل توافق على توثيقه؟</span>
      <Button type="button" size="sm" onClick={onAccept} disabled={pending}>
        توثيق الاتفاق الودي
      </Button>
    </div>
  );
}

function ProposalFields({ draft }: { draft: ResponseDraft }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Select
        aria-label="الحل المقترح للاتفاق الودي"
        value={draft.proposedRemedy}
        onChange={(e) => draft.setProposedRemedy(e.target.value as DisputeRemedy)}
      >
        <RemedyOptions includeDismissed={false} />
      </Select>
      <RefundAmountInput
        remedy={draft.proposedRemedy}
        label="المبلغ المقترح بالشيكل"
        optionalPlaceholder="المبلغ بالشيكل (اختياري)"
        value={draft.proposedAmountShekels}
        onChange={draft.setProposedAmountShekels}
      />
    </div>
  );
}

/** Adds a reply or evidence; ticking the box turns it into a settlement proposal. */
export function ResponseForm({ draft }: { draft: ResponseDraft }) {
  return (
    <div className="space-y-3 border-t border-line pt-4">
      <Field label="إضافة رد أو دليل أو مقترح اتفاق ودي">
        {(control) => (
          <Textarea
            {...control}
            rows={2}
            value={draft.responseBody}
            onChange={(e) => draft.setResponseBody(e.target.value)}
            placeholder="اكتب ردك أو الأدلة التوضيحية..."
          />
        )}
      </Field>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-caption text-ink-muted">
        <input
          type="checkbox"
          checked={draft.proposeAgreement}
          onChange={(e) => draft.setProposeAgreement(e.target.checked)}
          className="size-5 shrink-0"
        />
        <span>تقديم هذا الرد كمقترح اتفاق ودي للطرف الآخر</span>
      </label>
      {draft.proposeAgreement && <ProposalFields draft={draft} />}
      <Button
        type="button"
        disabled={draft.responseBody.trim().length < 4 || draft.mutation.isPending}
        onClick={draft.submit}
        fullWidthOnMobile
      >
        {draft.mutation.isPending ? 'جارٍ الإرسال...' : 'إرسال الرد'}
      </Button>
    </div>
  );
}

/** The single appeal a buyer or seller may file against the decision. */
export function AppealForm({ draft }: { draft: AppealDraft }) {
  return (
    <div className="space-y-3 rounded-tile bg-accent-soft p-4">
      <div className="text-subhead font-bold text-accent">الاعتراض على القرار (مرة واحدة)</div>
      <Textarea
        aria-label="سبب الاستئناف"
        rows={2}
        value={draft.appealReason}
        onChange={(e) => draft.setAppealReason(e.target.value)}
        placeholder="وضّح سبب الاستئناف وأي دليل إضافي..."
      />
      <Button
        type="button"
        variant="danger"
        disabled={draft.appealReason.trim().length < 8 || draft.mutation.isPending}
        onClick={() => draft.mutation.mutate()}
        fullWidthOnMobile
      >
        {draft.mutation.isPending ? 'جارٍ الإرسال...' : 'تقديم الاستئناف الوحيد'}
      </Button>
    </div>
  );
}
