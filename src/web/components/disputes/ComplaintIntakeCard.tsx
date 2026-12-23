import { FileWarning } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  DISPUTE_REASONS,
  DISPUTE_REASON_LABELS_AR,
  type DisputeReason,
  type DisputeRemedy,
} from '@domain/disputes/rules';
import { InlineError } from '@web/components/InlineMessages';
import { ReturnTerms } from '@web/components/ReturnTerms';
import { RemedyOptions } from '@web/components/disputes/RemedyFields';
import type { ComplaintIntake } from '@web/components/disputes/use-complaint-intake';
import type { DisputePageState } from '@web/components/disputes/use-dispute-page';
import { Button, buttonClass, Card, EmptyState, Field, Input, Select, Textarea } from '@web/components/ui';
import type { AccessibleDisputeOrderDto } from '@web/lib/disputes-api';
import {
  ORDER_STATUS_LABELS_AR,
  PAYMENT_STATUS_LABELS_AR,
  formatBidiShekels,
  labelOrFallback,
} from '@web/lib/formatters';

type IntakeProps = { intake: ComplaintIntake };

/** Picks the order. Orders that cannot take a complaint are listed but disabled. */
function OrderPicker({ intake, orders }: IntakeProps & { orders: AccessibleDisputeOrderDto[] }) {
  const selectedOrder = orders.find((o) => o.id === intake.selectedOrderId) ?? null;
  return (
    <>
      <Field label="اختر الطلب المتاح" className="md:col-span-2">
        {(control) => (
          <Select
            {...control}
            value={intake.selectedOrderId}
            onChange={(e) => intake.setSelectedOrderId(e.target.value)}
          >
            <option value="">— اختر طلباً لفتح شكوى —</option>
            {orders.map((o) => (
              <option key={o.id} value={o.id} disabled={!o.canOpenDispute}>
                {o.primaryTitleAr} —{' '}
                {formatBidiShekels(o.subtotalAgorot, { alwaysDecimals: true })} (
                {labelOrFallback(ORDER_STATUS_LABELS_AR, o.status)} •{' '}
                {labelOrFallback(PAYMENT_STATUS_LABELS_AR, o.paymentStatus)}
                {o.activeDisputeId ? ' • يوجد نزاع مفتوح' : ''})
              </option>
            ))}
          </Select>
        )}
      </Field>

      {selectedOrder && (
        <div className="rounded-tile bg-sunken p-3.5 md:col-span-2">
          <ReturnTerms
            channel={selectedOrder.sellerChannel}
            returnPolicyCode={selectedOrder.returnPolicyCode}
            returnWindowHours={selectedOrder.returnWindowHours}
          />
        </div>
      )}
    </>
  );
}

function ReasonAndRemedyFields({ intake }: IntakeProps) {
  return (
    <>
      <Field label="سبب الشكوى">
        {(control) => (
          <Select
            {...control}
            value={intake.reason}
            onChange={(e) => intake.setReason(e.target.value as DisputeReason)}
          >
            {DISPUTE_REASONS.map((r) => (
              <option key={r} value={r}>
                {DISPUTE_REASON_LABELS_AR[r]}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="الحل المطلوب">
        {(control) => (
          <Select
            {...control}
            value={intake.requestedRemedy}
            onChange={(e) => intake.setRequestedRemedy(e.target.value as DisputeRemedy)}
          >
            <RemedyOptions includeDismissed={false} />
          </Select>
        )}
      </Field>
    </>
  );
}

function DetailsFields({ intake }: IntakeProps) {
  return (
    <>
      <Field label="تفاصيل الشكوى والأدلة" className="md:col-span-2">
        {(control) => (
          <Textarea
            {...control}
            rows={3}
            value={intake.detailsAr}
            onChange={(e) => intake.setDetailsAr(e.target.value)}
            placeholder="اشرح المشكلة بدقة مقارنةً بالوصف والصور والقياسات المعلنة..."
          />
        )}
      </Field>

      <Field label="دليل إضافي (اختياري — مرجع صورة أو ملاحظة قياس)" className="md:col-span-2">
        {(control) => (
          <Input
            {...control}
            type="text"
            value={intake.evidenceNote}
            onChange={(e) => intake.setEvidenceNote(e.target.value)}
            placeholder="مثال: قياس الصدر الفعلي 46 سم بدلاً من 54 سم"
          />
        )}
      </Field>
    </>
  );
}

function ComplaintForm({ intake, orders }: IntakeProps & { orders: AccessibleDisputeOrderDto[] }) {
  const { canSubmit, openMutation } = intake;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <OrderPicker intake={intake} orders={orders} />
        <ReasonAndRemedyFields intake={intake} />
        <DetailsFields intake={intake} />
      </div>

      <div className="flex flex-col gap-2 sm:items-start">
        {!canSubmit && <p className="m-0 text-caption text-ink-muted">اختر طلباً واكتب 8 أحرف على الأقل</p>}
        <Button
          type="button"
          disabled={!canSubmit || openMutation.isPending}
          onClick={() => openMutation.mutate()}
          fullWidthOnMobile
        >
          {openMutation.isPending ? 'جارٍ تسجيل الشكوى...' : 'فتح شكوى خاصة وتجميد التسوية'}
        </Button>
      </div>
    </div>
  );
}

function IntakeBody({ page }: { page: DisputePageState }) {
  const { isLoading, isError, error, data } = page.lists.orders;
  const orders = data?.items ?? [];
  if (isLoading) {
    return (
      <p role="status" className="m-0 text-body text-ink-muted">
        جارٍ تحميل الطلبات المؤهلة...
      </p>
    );
  }
  if (isError) return <InlineError>{(error as Error).message}</InlineError>;
  if (!orders.some((o) => o.canOpenDispute)) {
    return (
      <EmptyState
        icon={FileWarning}
        title="لا توجد طلبات مؤهلة لفتح شكوى"
        headingLevel={3}
        action={
          <Link to="/cart" className={buttonClass({ variant: 'secondary' })}>
            عرض الطلبات
          </Link>
        }
      />
    );
  }
  return <ComplaintForm intake={page.intake} orders={orders} />;
}

/** The card where a buyer or seller opens a private complaint about one of their orders. */
export function ComplaintIntakeCard({ page }: { page: DisputePageState }) {
  return (
    <Card className="space-y-4">
      <div className="flex items-center gap-2">
        <FileWarning className="size-5 shrink-0 text-accent" aria-hidden="true" />
        <h2 className="m-0 text-heading font-bold text-ink">فتح شكوى خاصة على طلب</h2>
      </div>
      <IntakeBody page={page} />
    </Card>
  );
}
