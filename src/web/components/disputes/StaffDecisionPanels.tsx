import { Gavel } from 'lucide-react';
import type { DisputeRemedy } from '@domain/disputes/rules';
import { RefundAmountInput, remedyOptions } from '@web/components/disputes/RemedyFields';
import type { AppealOutcome, AppealResolution, StaffDecision } from '@web/components/disputes/use-staff-actions';
import { Button, Field, Select, Textarea } from '@web/components/ui';

/** Lets staff decide before the 48-hour reply window ends. */
function OverrideWindowToggle({ decision }: { decision: StaffDecision }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-caption font-medium text-accent">
      <input
        type="checkbox"
        checked={decision.overrideWindow}
        onChange={(e) => decision.setOverrideWindow(e.target.checked)}
        className="size-5 shrink-0"
      />
      <span>
        تجاوز مهلة الـ{' '}
        <bdi dir="ltr" className="tabular-nums">
          48
        </bdi>{' '}
        ساعة المتبقية بقرار إداري مستعجل
      </span>
    </label>
  );
}

/** Staff record their decision on an open case. */
export function StaffDecisionPanel({ decision, canOverrideWindow }: { decision: StaffDecision; canOverrideWindow: boolean }) {
  return (
    <div className="space-y-3.5 rounded-tile bg-sunken p-4">
      <div className="flex items-center gap-1.5 text-subhead font-bold text-ink">
        <Gavel className="size-4 text-brand" aria-hidden="true" />
        <span>إصدار قرار الإدارة</span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          aria-label="قرار الإدارة"
          value={decision.decidedRemedy}
          onChange={(e) => decision.setDecidedRemedy(e.target.value as DisputeRemedy)}
        >
          {remedyOptions()}
        </Select>
        <RefundAmountInput
          remedy={decision.decidedRemedy}
          label="مبلغ الاسترداد المقرر بالشيكل"
          optionalPlaceholder="مبلغ الاسترداد بالشيكل (اختياري)"
          value={decision.decidedRefundShekels}
          onChange={decision.setDecidedRefundShekels}
        />
      </div>
      <Field label="أسباب وتفاصيل القرار">
        {(control) => (
          <Textarea
            {...control}
            rows={2}
            value={decision.decisionSummary}
            onChange={(e) => decision.setDecisionSummary(e.target.value)}
            placeholder="اكتب أسباب القرار استناداً إلى سجل التسليم والصور..."
          />
        )}
      </Field>
      {canOverrideWindow && <OverrideWindowToggle decision={decision} />}
      <Button
        type="button"
        disabled={decision.decisionSummary.trim().length < 8 || decision.mutation.isPending}
        onClick={decision.submit}
        fullWidthOnMobile
      >
        {decision.mutation.isPending ? 'جارٍ التسجيل...' : 'تسجيل قرار الإدارة'}
      </Button>
    </div>
  );
}

function AppealChoices({ resolution }: { resolution: AppealResolution }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Select
        aria-label="نتيجة الاستئناف"
        value={resolution.appealOutcome}
        onChange={(e) => resolution.setAppealOutcome(e.target.value as AppealOutcome)}
      >
        <option value="upheld">تأييد القرار السابق</option>
        <option value="overturned">إلغاء وتعديل القرار</option>
        <option value="modified">تعديل جزئي للقرار</option>
      </Select>
      <Select
        aria-label="الحل النهائي بعد الاستئناف"
        value={resolution.appealFinalRemedy}
        onChange={(e) => resolution.setAppealFinalRemedy(e.target.value as DisputeRemedy)}
      >
        {remedyOptions()}
      </Select>
    </div>
  );
}

/** Staff give the final ruling on an appeal, which closes the case. */
export function AppealResolutionPanel({ resolution }: { resolution: AppealResolution }) {
  const { mutation } = resolution;
  return (
    <div className="space-y-3.5 rounded-tile bg-accent-soft p-4">
      <div className="text-subhead font-bold text-accent">البت النهائي في الاستئناف</div>
      <AppealChoices resolution={resolution} />
      <RefundAmountInput
        remedy={resolution.appealFinalRemedy}
        label="مبلغ الاسترداد النهائي بالشيكل"
        optionalPlaceholder="مبلغ الاسترداد النهائي (اختياري)"
        value={resolution.appealRefundShekels}
        onChange={resolution.setAppealRefundShekels}
      />
      <Textarea
        aria-label="قرار الاستئناف النهائي"
        rows={2}
        value={resolution.appealDecisionText}
        onChange={(e) => resolution.setAppealDecisionText(e.target.value)}
        placeholder="اكتب قرار الاستئناف النهائي..."
      />
      <Button
        type="button"
        variant="danger"
        disabled={resolution.appealDecisionText.trim().length < 8 || mutation.isPending}
        onClick={resolution.submit}
        fullWidthOnMobile
      >
        {mutation.isPending ? 'جارٍ الاعتماد...' : 'اعتماد القرار النهائي وإغلاق القضية'}
      </Button>
    </div>
  );
}
