import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileWarning,
  Gavel,
  Lock,
  MessageSquare,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  BUYER_RELIABILITY_EVENT_LABELS_AR,
  BUYER_RELIABILITY_EVENT_TYPES,
  DISPUTE_REASONS,
  DISPUTE_REASON_LABELS_AR,
  DISPUTE_REMEDIES,
  DISPUTE_REMEDY_LABELS_AR,
  DISPUTE_STATUSES,
  DISPUTE_STATUS_LABELS_AR,
  REFUND_PROCESSING_LABELS_AR,
  isRefundRemedy,
  type BuyerReliabilityEventType,
  type BuyerReliabilityFaultSource,
  type DisputeReason,
  type DisputeRemedy,
} from '@domain/disputes/rules';
import { parseShekelsToAgorot } from '@shared/arabic/normalize';
import { Money } from '@web/components/Badges';
import { ReturnTerms } from '@web/components/ReturnTerms';
import { fetchMe } from '@web/lib/api';
import {
  acceptDisputeAgreement,
  decideDisputeAsStaff,
  executeAdminFullRefund,
  executeAdminPartialRefund,
  fetchAccessibleDisputeOrders,
  fetchAdminDisputes,
  fetchDisputeDetail,
  fetchMyDisputes,
  openDispute,
  parseDisputeRefundAmountInput,
  postDisputeResponse,
  recordBuyerReliabilityAsStaff,
  resolveAppealAsStaff,
  submitDisputeAppeal,
  type DisputeCaseDto,
} from '@web/lib/disputes-api';
import {
  ORDER_STATUS_LABELS_AR,
  PAYMENT_STATUS_LABELS_AR,
  formatBidiShekels,
  formatPalestineDateTime,
  labelOrFallback,
} from '@web/lib/formatters';

export function DisputesPage() {
  const qc = useQueryClient();
  const { data: meData } = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const user = meData?.user ?? null;
  const isStaff = user?.role === 'staff' || user?.role === 'admin';

  const [viewTab, setViewTab] = useState<'mine' | 'staff'>('mine');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedDisputeId, setSelectedDisputeId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Complaint intake form state
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [reason, setReason] = useState<DisputeReason>('undisclosed_defect');
  const [requestedRemedy, setRequestedRemedy] = useState<DisputeRemedy>('full_refund');
  const [detailsAr, setDetailsAr] = useState<string>('');
  const [evidenceNote, setEvidenceNote] = useState<string>('');

  // Response form state
  const [responseBody, setResponseBody] = useState<string>('');
  const [proposeAgreement, setProposeAgreement] = useState<boolean>(false);
  const [proposedRemedy, setProposedRemedy] = useState<DisputeRemedy>('partial_refund');
  const [proposedAmountShekels, setProposedAmountShekels] = useState<string>('');

  // Appeal form state
  const [appealReason, setAppealReason] = useState<string>('');

  // Staff adjudication form state
  const [decidedRemedy, setDecidedRemedy] = useState<DisputeRemedy>('full_refund');
  const [decidedRefundShekels, setDecidedRefundShekels] = useState<string>('');
  const [decisionSummary, setDecisionSummary] = useState<string>('');
  const [overrideWindow, setOverrideWindow] = useState<boolean>(false);

  // Staff appeal decision state
  const [appealOutcome, setAppealOutcome] = useState<'upheld' | 'overturned' | 'modified'>('upheld');
  const [appealFinalRemedy, setAppealFinalRemedy] = useState<DisputeRemedy>('dismissed');
  const [appealRefundShekels, setAppealRefundShekels] = useState<string>('');
  const [appealDecisionText, setAppealDecisionText] = useState<string>('');

  // Staff pending refund cash execution state
  const [cashRefundConfirmShekels, setCashRefundConfirmShekels] = useState<string>('');
  const [cashRefundConfirmed, setCashRefundConfirmed] = useState<boolean>(false);

  // Staff private buyer reliability form state
  const [reliabilityEventType, setReliabilityEventType] =
    useState<BuyerReliabilityEventType>('justified_refusal');
  const [reliabilityFaultSource, setReliabilityFaultSource] =
    useState<BuyerReliabilityFaultSource>('seller_misdescription');
  const [reliabilityNotes, setReliabilityNotes] = useState<string>('');

  const { data: ordersData } = useQuery({
    queryKey: ['dispute-accessible-orders', user?.id ?? null],
    queryFn: fetchAccessibleDisputeOrders,
    enabled: Boolean(user?.phoneVerified),
  });

  const { data: myDisputesData, isLoading: loadingMine } = useQuery({
    queryKey: ['disputes-mine', user?.id ?? null, statusFilter],
    queryFn: () => fetchMyDisputes(statusFilter),
    enabled: Boolean(user?.phoneVerified),
  });

  const { data: staffDisputesData, isLoading: loadingStaff } = useQuery({
    queryKey: ['disputes-staff', user?.id ?? null, statusFilter],
    queryFn: () => fetchAdminDisputes(statusFilter),
    enabled: Boolean(user?.phoneVerified && isStaff),
  });

  const activeList: DisputeCaseDto[] =
    isStaff && viewTab === 'staff'
      ? (staffDisputesData?.items ?? [])
      : (myDisputesData?.items ?? []);

  const effectiveDisputeId = selectedDisputeId ?? activeList[0]?.id ?? null;

  const { data: detailData, isLoading: loadingDetail } = useQuery({
    queryKey: ['dispute-detail', effectiveDisputeId],
    queryFn: () => fetchDisputeDetail(effectiveDisputeId!),
    enabled: Boolean(user?.phoneVerified && effectiveDisputeId),
  });

  const refreshAll = (nextSelectedId?: string) => {
    qc.invalidateQueries({ queryKey: ['dispute-accessible-orders'] });
    qc.invalidateQueries({ queryKey: ['disputes-mine'] });
    qc.invalidateQueries({ queryKey: ['disputes-staff'] });
    qc.invalidateQueries({ queryKey: ['dispute-detail'] });
    if (nextSelectedId) setSelectedDisputeId(nextSelectedId);
  };

  const openMutation = useMutation({
    mutationFn: () =>
      openDispute({
        orderId: selectedOrderId,
        reason,
        requestedRemedy,
        detailsAr: detailsAr.trim(),
        evidence: evidenceNote.trim()
          ? [{ kind: 'text_note', labelAr: 'ملاحظة ودليل مرفق', value: evidenceNote.trim() }]
          : [],
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(
        res.holdPlaced
          ? 'تم تسجيل الشكوى الخاصة وتجميد مستحقات الطلب من التسوية الأسبوعية، وبدأت مهلة ٤٨ ساعة لرد الطرف الآخر.'
          : 'تم تسجيل الشكوى الخاصة وبدأت مهلة ٤٨ ساعة لرد الطرف الآخر.',
      );
      setDetailsAr('');
      setEvidenceNote('');
      refreshAll(res.dispute.id);
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const responseMutation = useMutation({
    mutationFn: (proposedAmountAgorot: number | undefined) =>
      postDisputeResponse(effectiveDisputeId!, {
        kind: proposeAgreement ? 'agreement_proposal' : 'response',
        bodyAr: responseBody.trim(),
        ...(proposeAgreement
          ? {
              proposedRemedy,
              proposedAmountAgorot,
            }
          : {}),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('تم تسجيل ردك في ملف القضية الخاص.');
      setResponseBody('');
      setProposeAgreement(false);
      setProposedAmountShekels('');
      refreshAll();
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const handleSubmitResponse = () => {
    if (proposeAgreement) {
      const parsed = parseDisputeRefundAmountInput(proposedRemedy, proposedAmountShekels);
      if (!parsed.ok) {
        setNotice(null);
        setErrorMsg(parsed.error);
        return;
      }
      setErrorMsg(null);
      responseMutation.mutate(parsed.amountAgorot);
      return;
    }
    setErrorMsg(null);
    responseMutation.mutate(undefined);
  };

  const acceptAgreementMutation = useMutation({
    mutationFn: () => acceptDisputeAgreement(effectiveDisputeId!),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(
        res.refundProcessingStatus === 'pending_cash_refund'
          ? 'تم توثيق الاتفاق الودي، وتبقى التسوية معلّقة لحين تنفيذ الاسترداد المالي بشكل منفصل.'
          : 'تم توثيق الاتفاق الودي وإغلاق تعليق التسوية.',
      );
      refreshAll();
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const appealMutation = useMutation({
    mutationFn: () =>
      submitDisputeAppeal(effectiveDisputeId!, {
        reasonAr: appealReason.trim(),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('تم تقديم الاستئناف الوحيد المسموح به وأُحيلت القضية للمراجعة النهائية.');
      setAppealReason('');
      refreshAll();
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const decideMutation = useMutation({
    mutationFn: (decidedRefundAgorot: number | undefined) =>
      decideDisputeAsStaff(effectiveDisputeId!, {
        decidedRemedy,
        decidedRefundAgorot,
        decisionSummaryAr: decisionSummary.trim(),
        overrideResponseWindow: overrideWindow,
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(
        res.holdKeptForRefund
          ? 'تم تسجيل قرار الاسترداد بشكل منفصل عن الصرف النقدي، وبقي تعليق التسوية نشطاً لحين تنفيذ الاسترداد.'
          : 'تم تسجيل قرار الإدارة وفك تعليق التسوية عن الطلب.',
      );
      setDecisionSummary('');
      setDecidedRefundShekels('');
      refreshAll();
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const handleSubmitDecision = () => {
    const parsed = parseDisputeRefundAmountInput(decidedRemedy, decidedRefundShekels);
    if (!parsed.ok) {
      setNotice(null);
      setErrorMsg(parsed.error);
      return;
    }
    setErrorMsg(null);
    decideMutation.mutate(parsed.amountAgorot);
  };

  const resolveAppealMutation = useMutation({
    mutationFn: (decidedRefundAgorot: number | undefined) =>
      resolveAppealAsStaff(effectiveDisputeId!, {
        outcome: appealOutcome,
        decidedRemedy: appealFinalRemedy,
        decidedRefundAgorot,
        appealDecisionAr: appealDecisionText.trim(),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('تم تسجيل قرار الاستئناف النهائي وإغلاق القضية.');
      setAppealDecisionText('');
      setAppealRefundShekels('');
      refreshAll();
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const handleSubmitAppealDecision = () => {
    const parsed = parseDisputeRefundAmountInput(appealFinalRemedy, appealRefundShekels);
    if (!parsed.ok) {
      setNotice(null);
      setErrorMsg(parsed.error);
      return;
    }
    setErrorMsg(null);
    resolveAppealMutation.mutate(parsed.amountAgorot);
  };

  const executeRefundMutation = useMutation({
    mutationFn: (params: {
      dispute: DisputeCaseDto;
      confirmedAgorot: number;
    }) => {
      const { dispute, confirmedAgorot } = params;
      const order = detailData?.order ?? null;
      const orderTotalAgorot = order ? order.subtotalAgorot + order.deliveryFeeAgorot : null;
      const isPartial =
        dispute.decidedRemedy === 'partial_refund' ||
        (orderTotalAgorot !== null && confirmedAgorot < orderTotalAgorot);
      const rawReason = dispute.decisionSummaryAr?.trim() || 'تنفيذ قرار الاسترداد للنزاع';
      const reason = rawReason.length >= 3 ? rawReason.slice(0, 400) : 'تنفيذ قرار الاسترداد للنزاع';
      const idempotencyKey = `dispute-refund-${dispute.id}`;

      if (isPartial) {
        const principalAgorot =
          order && confirmedAgorot > order.subtotalAgorot
            ? order.subtotalAgorot
            : confirmedAgorot;
        const deliveryRefundAgorot =
          order && confirmedAgorot > order.subtotalAgorot
            ? confirmedAgorot - order.subtotalAgorot
            : undefined;
        return executeAdminPartialRefund(dispute.orderId, {
          reason,
          principalAgorot,
          ...(deliveryRefundAgorot && deliveryRefundAgorot > 0 ? { deliveryRefundAgorot } : {}),
          actualRefundedAgorot: confirmedAgorot,
          releaseDisputeHold: true,
          idempotencyKey,
        });
      }

      return executeAdminFullRefund(dispute.orderId, {
        reason,
        actualRefundedAgorot: confirmedAgorot,
        idempotencyKey,
      });
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(
        `تم تنفيذ الاسترداد النقدي وفك تعليق التسوية بنجاح (مرجع الإيصال: ${res.receiptRef}).`,
      );
      setCashRefundConfirmShekels('');
      setCashRefundConfirmed(false);
      refreshAll();
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const handleExecutePendingRefund = () => {
    if (!activeDispute || !activeDispute.decidedRemedy || !isRefundRemedy(activeDispute.decidedRemedy)) {
      return;
    }
    if (!cashRefundConfirmed) {
      setNotice(null);
      setErrorMsg('يرجى تأكيد تسليم المبلغ النقدي للمشتري قبل تنفيذ الاسترداد.');
      return;
    }
    const confirmedAgorot = parseShekelsToAgorot(cashRefundConfirmShekels.trim());
    if (confirmedAgorot === null || confirmedAgorot <= 0) {
      setNotice(null);
      setErrorMsg('يرجى إدخال المبلغ النقدي المصروف بالشيكل بشكل صحيح (مثال: 45.5 أو ٤٥٫٥).');
      return;
    }
    const expectedAgorot =
      activeDispute.decidedRefundAgorot && activeDispute.decidedRefundAgorot > 0
        ? activeDispute.decidedRefundAgorot
        : activeDispute.disputedAmountAgorot;
    if (confirmedAgorot !== expectedAgorot) {
      setNotice(null);
      setErrorMsg('المبلغ النقدي المؤكَّد لا يطابق مبلغ الاسترداد المقرَّر في القضية.');
      return;
    }
    setErrorMsg(null);
    executeRefundMutation.mutate({ dispute: activeDispute, confirmedAgorot });
  };

  const reliabilityMutation = useMutation({
    mutationFn: () =>
      recordBuyerReliabilityAsStaff({
        buyerId: detailData!.dispute.buyerId,
        orderId: detailData!.dispute.orderId,
        disputeId: detailData!.dispute.id,
        eventType: reliabilityEventType,
        faultSource: reliabilityFaultSource,
        notesAr: reliabilityNotes.trim(),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(
        res.countsAgainstReliability
          ? 'تم توثيق الواقعة في سجل الموثوقية الخاص للمشتري.'
          : 'تم توثيق الرفض المبرّر دون أي تأثير سلبي على موثوقية المشتري.',
      );
      setReliabilityNotes('');
      refreshAll();
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  if (!user?.phoneVerified) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#295b42]/30 bg-[#eaf3ee] p-6 space-y-3">
        <div className="flex items-center gap-2 font-bold text-[#295b42]">
          <Lock className="h-5 w-5" aria-hidden="true" />
          <span>الشكاوى والنزاعات الخاصة</span>
        </div>
        <p className="m-0 text-sm text-[#1b211d]">
          يرجى توثيق رقم الهاتف لفتح شكوى خاصة أو متابعة قضاياك والرد خلال مهلة ٤٨ ساعة.
        </p>
        <Link
          to="/auth"
          className="inline-block rounded-xl bg-[#295b42] px-4 py-2 text-sm font-semibold text-white no-underline"
        >
          دخول وتوثيق الهاتف
        </Link>
      </div>
    );
  }

  const accessibleOrders = ordersData?.items ?? [];
  const selectedOrder = accessibleOrders.find((o) => o.id === selectedOrderId) ?? null;
  const activeDispute = detailData?.dispute ?? null;
  const latestProposal = detailData?.responses
    ? [...detailData.responses]
        .reverse()
        .find((r) => r.kind === 'agreement_proposal' && r.authorId !== user.id)
    : undefined;

  return (
    <div className="space-y-6" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Scale className="h-6 w-6 text-[#295b42]" aria-hidden="true" />
          <h1 className="m-0 text-2xl font-bold text-[#1b211d]">الشكاوى والنزاعات الخاصة</h1>
        </div>
        <span className="rounded-full border border-[#e4dfd4] bg-[#ffffff] px-3 py-1 text-xs text-[#4c5750]">
          مهلة الرد: ٤٨ ساعة • استئناف واحد محدد
        </span>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-[#295b42]/30 bg-[#eaf3ee] p-3 text-xs text-[#295b42]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[#b4532e]/40 bg-[#fceee8] p-3 text-xs text-(--accent-terracotta)"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Private Complaint Intake Section */}
      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <FileWarning className="h-5 w-5 text-(--accent-terracotta)" aria-hidden="true" />
          <h2 className="m-0 text-base font-bold text-[#1b211d]">فتح شكوى خاصة على طلب</h2>
        </div>
        <p className="m-0 text-xs text-[#4c5750]">
          تُسجَّل الشكوى بشكل خاص بين طرفي الطلب والإدارة، ويُجمَّد المبلغ المتنازع عليه فوراً خارج التسوية الأسبوعية حتى البت أو إتمام الاسترداد.
        </p>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="space-y-1 md:col-span-2">
            <label htmlFor="dispute-order-select" className="block text-xs font-semibold text-[#1b211d]">
              اختر الطلب المتاح
            </label>
            <select
              id="dispute-order-select"
              value={selectedOrderId}
              onChange={(e) => setSelectedOrderId(e.target.value)}
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm text-[#1b211d]"
            >
              <option value="">— اختر طلباً لفتح شكوى —</option>
              {accessibleOrders.map((o) => (
                <option key={o.id} value={o.id} disabled={!o.canOpenDispute}>
                  {o.primaryTitleAr} — {formatBidiShekels(o.subtotalAgorot, { alwaysDecimals: true })} (
                  {labelOrFallback(ORDER_STATUS_LABELS_AR, o.status)} •{' '}
                  {labelOrFallback(PAYMENT_STATUS_LABELS_AR, o.paymentStatus)}
                  {o.activeDisputeId ? ' • يوجد نزاع مفتوح' : ''})
                </option>
              ))}
            </select>
            {accessibleOrders.length === 0 && (
              <p className="m-0 text-xs text-[#4c5750]">لا توجد طلبات مرتبطة بحسابك حالياً.</p>
            )}
          </div>

          {selectedOrder && (
            <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3 md:col-span-2">
              <ReturnTerms
                channel={selectedOrder.sellerChannel}
                returnPolicyCode={selectedOrder.returnPolicyCode}
                returnWindowHours={selectedOrder.returnWindowHours}
              />
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="dispute-reason-select" className="block text-xs font-semibold text-[#1b211d]">
              سبب الشكوى
            </label>
            <select
              id="dispute-reason-select"
              value={reason}
              onChange={(e) => setReason(e.target.value as DisputeReason)}
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm text-[#1b211d]"
            >
              {DISPUTE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {DISPUTE_REASON_LABELS_AR[r]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="dispute-remedy-select" className="block text-xs font-semibold text-[#1b211d]">
              المعالجة المطلوبة
            </label>
            <select
              id="dispute-remedy-select"
              value={requestedRemedy}
              onChange={(e) => setRequestedRemedy(e.target.value as DisputeRemedy)}
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm text-[#1b211d]"
            >
              {DISPUTE_REMEDIES.filter((r) => r !== 'dismissed').map((r) => (
                <option key={r} value={r}>
                  {DISPUTE_REMEDY_LABELS_AR[r]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1 md:col-span-2">
            <label htmlFor="dispute-details-input" className="block text-xs font-semibold text-[#1b211d]">
              تفاصيل الشكوى والأدلة
            </label>
            <textarea
              id="dispute-details-input"
              rows={3}
              value={detailsAr}
              onChange={(e) => setDetailsAr(e.target.value)}
              placeholder="اشرح المشكلة بدقة مقارنةً بالوصف والصور والقياسات المعلنة..."
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm text-[#1b211d]"
            />
          </div>

          <div className="space-y-1 md:col-span-2">
            <label htmlFor="dispute-evidence-input" className="block text-xs font-semibold text-[#1b211d]">
              دليل إضافي (اختياري — مرجع صورة أو ملاحظة قياس)
            </label>
            <input
              id="dispute-evidence-input"
              type="text"
              value={evidenceNote}
              onChange={(e) => setEvidenceNote(e.target.value)}
              placeholder="مثال: قياس الصدر الفعلي ٤٦ سم بدلاً من ٥٤ سم"
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm text-[#1b211d]"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={!selectedOrderId || detailsAr.trim().length < 8 || openMutation.isPending}
          onClick={() => openMutation.mutate()}
          className="rounded-xl bg-[#295b42] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {openMutation.isPending ? 'جاري تسجيل الشكوى...' : 'فتح شكوى خاصة وتجميد التسوية'}
        </button>
      </section>

      {/* Cases Queue & Filter */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setViewTab('mine');
                setSelectedDisputeId(null);
                setCashRefundConfirmShekels('');
                setCashRefundConfirmed(false);
                setErrorMsg(null);
              }}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
                viewTab === 'mine'
                  ? 'bg-[#295b42] text-white'
                  : 'border border-[#c9c1b0] bg-[#ffffff] text-[#1b211d]'
              }`}
            >
              قضاياي الخاصة ({myDisputesData?.items.length ?? 0})
            </button>
            {isStaff && (
              <button
                type="button"
                onClick={() => {
                  setViewTab('staff');
                  setSelectedDisputeId(null);
                  setCashRefundConfirmShekels('');
                  setCashRefundConfirmed(false);
                  setErrorMsg(null);
                }}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
                  viewTab === 'staff'
                    ? 'bg-[#1b211d] text-white'
                    : 'border border-[#c9c1b0] bg-[#ffffff] text-[#1b211d]'
                }`}
              >
                قضايا الإدارة ({staffDisputesData?.items.length ?? 0})
              </button>
            )}
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-2">
            <label htmlFor="dispute-status-filter" className="text-xs text-[#4c5750]">
              تصفية الحالة:
            </label>
            <select
              id="dispute-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-w-0 max-w-full rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs text-[#1b211d]"
            >
              <option value="all">جميع الحالات</option>
              {DISPUTE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {DISPUTE_STATUS_LABELS_AR[st]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Cases List */}
          <div className="space-y-2.5 lg:col-span-5">
            {(viewTab === 'staff' ? loadingStaff : loadingMine) ? (
              <p className="text-xs text-[#4c5750]">جاري تحميل القضايا...</p>
            ) : activeList.length === 0 ? (
              <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 text-xs text-[#4c5750]">
                لا توجد قضايا نزاع في هذه القائمة حالياً.
              </div>
            ) : (
              activeList.map((d) => {
                const isSelected = d.id === effectiveDisputeId;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedDisputeId(d.id);
                      setCashRefundConfirmShekels('');
                      setCashRefundConfirmed(false);
                      setErrorMsg(null);
                    }}
                    className={`w-full rounded-2xl border p-4 text-start transition ${
                      isSelected
                        ? 'border-[#295b42] bg-[#eaf3ee]'
                        : 'border-[#e4dfd4] bg-[#ffffff] hover:border-[#c9c1b0]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-bold text-[#1b211d]">
                        {d.primaryTitleAr ?? `طلب #${d.orderId.slice(0, 8)}`}
                      </div>
                      <span className="shrink-0 rounded-full bg-[#faf8f4] px-2 py-0.5 text-[11px] font-semibold text-[#1b211d]">
                        <Money agorot={d.disputedAmountAgorot} alwaysDecimals />
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[#4c5750]">
                      {DISPUTE_REASON_LABELS_AR[d.reason]}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="rounded-md bg-[#ffffff] px-2 py-0.5 font-medium text-[#295b42]">
                        {DISPUTE_STATUS_LABELS_AR[d.status]}
                      </span>
                      {d.holdActive && (
                        <span className="rounded-md bg-[#fceee8] px-2 py-0.5 font-semibold text-(--accent-terracotta)">
                          التسوية معلّقة
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Case Detail Panel */}
          <div className="lg:col-span-7">
            {!effectiveDisputeId ? (
              <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-6 text-xs text-[#4c5750]">
                اختر قضية من القائمة لعرض التفاصيل والردود وقرار الإدارة.
              </div>
            ) : loadingDetail || !activeDispute ? (
              <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-6 text-xs text-[#4c5750]">
                جاري تحميل تفاصيل القضية...
              </div>
            ) : (
              <div className="space-y-4 rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e4dfd4] pb-3">
                  <div>
                    <h3 className="m-0 text-lg font-bold text-[#1b211d]">
                      {activeDispute.primaryTitleAr ?? `قضية #${activeDispute.id.slice(0, 8)}`}
                    </h3>
                    <div className="mt-1 text-xs text-[#4c5750]">
                      المشتري: {activeDispute.buyerAlias ?? '-'} • البائع:{' '}
                      {activeDispute.sellerDisplayName ?? '-'}
                    </div>
                  </div>
                  <div className="text-end text-xs">
                    <div className="font-bold text-[#1b211d]">
                      المبلغ المتنازع عليه: <Money agorot={activeDispute.disputedAmountAgorot} alwaysDecimals />
                    </div>
                    <div className="mt-0.5 text-[#4c5750]">
                      {DISPUTE_STATUS_LABELS_AR[activeDispute.status]}
                    </div>
                  </div>
                </div>

                {/* Hold & 48h Window Banner */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-[#1b211d]">
                      <Clock className="h-4 w-4 text-[#295b42]" aria-hidden="true" />
                      <span>مهلة رد الطرف الآخر (٤٨ ساعة)</span>
                    </div>
                    <div className="mt-1 text-[#4c5750]">
                      تنتهي في: {formatPalestineDateTime(activeDispute.responseDueAt)}
                    </div>
                  </div>

                  <div
                    className={`rounded-xl border p-3 text-xs ${
                      activeDispute.holdActive
                        ? 'border-[#b4532e]/40 bg-[#fceee8] text-(--accent-terracotta)'
                        : 'border-[#295b42]/30 bg-[#eaf3ee] text-[#295b42]'
                    }`}
                  >
                    <div className="font-semibold">
                      {activeDispute.holdActive
                        ? 'تعليق التسوية نشط — المبلغ مستبعد من الدفعات الأسبوعية'
                        : 'تم فك تعليق التسوية'}
                    </div>
                    <div className="mt-1">
                      {REFUND_PROCESSING_LABELS_AR[activeDispute.refundProcessingStatus]}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 text-xs space-y-1.5">
                  <div className="font-semibold text-[#1b211d]">
                    السبب: {DISPUTE_REASON_LABELS_AR[activeDispute.reason]} • المعالجة المطلوبة:{' '}
                    {DISPUTE_REMEDY_LABELS_AR[activeDispute.requestedRemedy]}
                  </div>
                  <p className="m-0 text-[#1b211d] leading-6">{activeDispute.detailsAr}</p>
                  {activeDispute.returnGuidanceAr && (
                    <p className="m-0 pt-1 text-[11px] text-[#4c5750]">
                      {activeDispute.returnGuidanceAr}
                    </p>
                  )}
                  {detailData?.order && (
                    <div className="pt-1">
                      <ReturnTerms
                        channel={detailData.order.sellerChannel}
                        returnPolicyCode={detailData.order.returnPolicyCode}
                        returnWindowHours={detailData.order.returnWindowHours}
                      />
                    </div>
                  )}
                </div>

                {/* Decision Summary if decided */}
                {activeDispute.decidedRemedy && (
                  <div className="rounded-xl border border-[#295b42]/35 bg-[#eaf3ee] p-3.5 text-xs space-y-1">
                    <div className="font-bold text-[#295b42]">
                      القرار المسجّل: {DISPUTE_REMEDY_LABELS_AR[activeDispute.decidedRemedy]}
                      {activeDispute.decidedRefundAgorot != null &&
                        activeDispute.decidedRefundAgorot > 0 && (
                          <>
                            {' '}
                            (<Money agorot={activeDispute.decidedRefundAgorot} alwaysDecimals />)
                          </>
                        )}
                    </div>
                    {activeDispute.decisionSummaryAr && (
                      <p className="m-0 text-[#1b211d]">{activeDispute.decisionSummaryAr}</p>
                    )}
                    {activeDispute.appealDecisionAr && (
                      <div className="mt-2 border-t border-[#295b42]/20 pt-2 text-[#1b211d]">
                        <strong>قرار الاستئناف النهائي:</strong> {activeDispute.appealDecisionAr}
                      </div>
                    )}
                  </div>
                )}

                {/* Staff Cash Refund Execution Panel for pending_cash_refund */}
                {isStaff &&
                  activeDispute.refundProcessingStatus === 'pending_cash_refund' &&
                  activeDispute.decidedRemedy &&
                  isRefundRemedy(activeDispute.decidedRemedy) && (
                    <div className="space-y-3 rounded-xl border border-[#b4532e]/40 bg-[#fceee8] p-4 text-xs">
                      <div className="font-bold text-(--accent-terracotta)">
                        تنفيذ الاسترداد النقدي المعلّق ({DISPUTE_REMEDY_LABELS_AR[activeDispute.decidedRemedy]})
                      </div>
                      <div className="text-[#1b211d]">
                        المبلغ المقرَّر صرفه للمشتري:{' '}
                        <strong>
                          <Money
                            agorot={
                              activeDispute.decidedRefundAgorot && activeDispute.decidedRefundAgorot > 0
                                ? activeDispute.decidedRefundAgorot
                                : activeDispute.disputedAmountAgorot
                            }
                            alwaysDecimals
                          />
                        </strong>
                      </div>
                      {activeDispute.status === 'appealed' ? (
                        <p className="m-0 text-(--accent-terracotta)">
                          تنفيذ الاسترداد متوقف مؤقتاً لحين البت النهائي في الاستئناف المفتوح.
                        </p>
                      ) : (
                        <>
                          <div className="space-y-1">
                            <label
                              htmlFor="dispute-cash-confirm-input"
                              className="block font-semibold text-[#1b211d]"
                            >
                              تأكيد المبلغ النقدي المصروف بالشيكل
                            </label>
                            <input
                              id="dispute-cash-confirm-input"
                              type="text"
                              inputMode="decimal"
                              value={cashRefundConfirmShekels}
                              onChange={(e) => setCashRefundConfirmShekels(e.target.value)}
                              placeholder="أعد إدخال المبلغ المصروف بالشيكل للتأكيد (مثال: ٤٥٫٥)"
                              className="w-full rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <label className="flex items-center gap-2 text-[#1b211d]">
                            <input
                              type="checkbox"
                              checked={cashRefundConfirmed}
                              onChange={(e) => setCashRefundConfirmed(e.target.checked)}
                            />
                            <span>أؤكد تسليم المبلغ النقدي للمشتري ومطابقته لقرار النزاع</span>
                          </label>
                          <button
                            type="button"
                            disabled={executeRefundMutation.isPending}
                            onClick={handleExecutePendingRefund}
                            className="rounded-xl bg-[#b4532e] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            {executeRefundMutation.isPending
                              ? 'جاري تنفيذ الاسترداد...'
                              : 'تنفيذ الاسترداد النقدي وفق القرار'}
                          </button>
                        </>
                      )}
                    </div>
                  )}

                {/* Responses Timeline */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#1b211d]">
                    <MessageSquare className="h-4 w-4 text-[#295b42]" aria-hidden="true" />
                    <span>سجل الردود والأدلة ({detailData?.responses.length ?? 0})</span>
                  </div>
                  {detailData?.responses.length === 0 ? (
                    <p className="m-0 text-xs text-[#4c5750]">لا توجد ردود مسجلة بعد.</p>
                  ) : (
                    <div className="space-y-2">
                      {detailData?.responses.map((r) => (
                        <div
                          key={r.id}
                          className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between text-[11px] text-[#4c5750]">
                            <span className="font-semibold text-[#1b211d]">
                              {r.authorAlias} ({r.authorRole === 'buyer' ? 'المشتري' : r.authorRole === 'seller' ? 'البائع' : 'الإدارة'})
                            </span>
                            <span>{formatPalestineDateTime(r.createdAt)}</span>
                          </div>
                          <p className="m-0 text-[#1b211d]">{r.bodyAr}</p>
                          {r.kind === 'agreement_proposal' && r.proposedRemedy && (
                            <div className="text-[11px] font-semibold text-[#295b42]">
                              مقترح اتفاق ودي: {DISPUTE_REMEDY_LABELS_AR[r.proposedRemedy]}
                              {r.proposedAmountAgorot != null && r.proposedAmountAgorot > 0 && (
                                <>
                                  {' '}• <Money agorot={r.proposedAmountAgorot} alwaysDecimals />
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Accept Mutual Agreement button if counterparty proposed */}
                {latestProposal &&
                  (activeDispute.status === 'open_awaiting_response' ||
                    activeDispute.status === 'responded_under_review') && (
                    <div className="rounded-xl border border-[#295b42]/40 bg-[#eaf3ee] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span>يوجد مقترح اتفاق ودي من الطرف الآخر. هل توافق على توثيقه؟</span>
                      <button
                        type="button"
                        onClick={() => acceptAgreementMutation.mutate()}
                        disabled={acceptAgreementMutation.isPending}
                        className="rounded-lg bg-[#295b42] px-3 py-1.5 font-semibold text-white"
                      >
                        توثيق الاتفاق الودي
                      </button>
                    </div>
                  )}

                {/* Add Response Form */}
                {activeDispute.status !== 'final_closed' && (
                  <div className="space-y-2 border-t border-[#e4dfd4] pt-3">
                    <label htmlFor="dispute-response-input" className="block text-xs font-bold text-[#1b211d]">
                      إضافة رد أو دليل أو مقترح اتفاق ودي
                    </label>
                    <textarea
                      id="dispute-response-input"
                      rows={2}
                      value={responseBody}
                      onChange={(e) => setResponseBody(e.target.value)}
                      placeholder="اكتب ردك أو الأدلة التوضيحية..."
                      className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-xs text-[#1b211d]"
                    />
                    <label className="flex items-center gap-2 text-xs text-[#4c5750]">
                      <input
                        type="checkbox"
                        checked={proposeAgreement}
                        onChange={(e) => setProposeAgreement(e.target.checked)}
                      />
                      <span>تقديم هذا الرد كمقترح اتفاق ودي للطرف الآخر</span>
                    </label>
                    {proposeAgreement && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <select
                          aria-label="الحل المقترح للاتفاق الودي"
                          value={proposedRemedy}
                          onChange={(e) => setProposedRemedy(e.target.value as DisputeRemedy)}
                          className="rounded-lg border border-[#c9c1b0] bg-[#faf8f4] px-2.5 py-1.5 text-xs"
                        >
                          {DISPUTE_REMEDIES.filter((r) => r !== 'dismissed').map((r) => (
                            <option key={r} value={r}>
                              {DISPUTE_REMEDY_LABELS_AR[r]}
                            </option>
                          ))}
                        </select>
                        {isRefundRemedy(proposedRemedy) && (
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label="المبلغ المقترح بالشيكل"
                            value={proposedAmountShekels}
                            onChange={(e) => setProposedAmountShekels(e.target.value)}
                            placeholder={
                              proposedRemedy === 'partial_refund'
                                ? 'مبلغ الاسترداد الجزئي بالشيكل (مطلوب)'
                                : 'المبلغ بالشيكل (اختياري)'
                            }
                            className="rounded-lg border border-[#c9c1b0] bg-[#faf8f4] px-2.5 py-1.5 text-xs"
                          />
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={responseBody.trim().length < 4 || responseMutation.isPending}
                      onClick={handleSubmitResponse}
                      className="rounded-xl bg-[#1b211d] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      إرسال الرد
                    </button>
                  </div>
                )}

                {/* Single Bounded Appeal Form (for buyer/seller after initial decision) */}
                {activeDispute.canAppeal &&
                  (user.id === activeDispute.buyerId || user.id === activeDispute.sellerId) && (
                    <div className="space-y-2 rounded-xl border border-[#b4532e]/35 bg-[#fceee8] p-4">
                      <div className="text-xs font-bold text-(--accent-terracotta)">
                        تقديم استئناف واحد على القرار
                      </div>
                      <textarea
                        aria-label="سبب الاستئناف"
                        rows={2}
                        value={appealReason}
                        onChange={(e) => setAppealReason(e.target.value)}
                        placeholder="وضّح سبب الاستئناف وأي دليل إضافي..."
                        className="w-full rounded-xl border border-[#c9c1b0] bg-[#ffffff] px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={appealReason.trim().length < 8 || appealMutation.isPending}
                        onClick={() => appealMutation.mutate()}
                        className="rounded-xl bg-[#b4532e] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        تقديم الاستئناف الوحيد
                      </button>
                    </div>
                  )}

                {/* Staff Adjudication & Appeal Resolution Panel */}
                {isStaff &&
                  (activeDispute.status === 'open_awaiting_response' ||
                    activeDispute.status === 'responded_under_review' ||
                    activeDispute.status === 'mutual_agreement') && (
                    <div className="space-y-3 rounded-xl border border-[#295b42]/40 bg-[#faf8f4] p-4">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#1b211d]">
                        <Gavel className="h-4 w-4 text-[#295b42]" aria-hidden="true" />
                        <span>إصدار قرار الإدارة (منفصل عن تنفيذ الاسترداد النقدي)</span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <select
                          aria-label="قرار الإدارة"
                          value={decidedRemedy}
                          onChange={(e) => setDecidedRemedy(e.target.value as DisputeRemedy)}
                          className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                        >
                          {DISPUTE_REMEDIES.map((r) => (
                            <option key={r} value={r}>
                              {DISPUTE_REMEDY_LABELS_AR[r]}
                            </option>
                          ))}
                        </select>
                        {isRefundRemedy(decidedRemedy) && (
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label="مبلغ الاسترداد المقرر بالشيكل"
                            value={decidedRefundShekels}
                            onChange={(e) => setDecidedRefundShekels(e.target.value)}
                            placeholder={
                              decidedRemedy === 'partial_refund'
                                ? 'مبلغ الاسترداد الجزئي بالشيكل (مطلوب)'
                                : 'مبلغ الاسترداد بالشيكل (اختياري)'
                            }
                            className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                          />
                        )}
                      </div>
                      <textarea
                        aria-label="حيثيات قرار الإدارة"
                        rows={2}
                        value={decisionSummary}
                        onChange={(e) => setDecisionSummary(e.target.value)}
                        placeholder="اكتب حيثيات القرار المسبّب استناداً إلى سجل التسليم والصور..."
                        className="w-full rounded-xl border border-[#c9c1b0] bg-[#ffffff] px-3 py-2 text-xs"
                      />
                      {activeDispute.status === 'open_awaiting_response' &&
                        !activeDispute.isResponseOverdue && (
                          <label className="flex items-center gap-2 text-xs text-(--accent-terracotta)">
                            <input
                              type="checkbox"
                              checked={overrideWindow}
                              onChange={(e) => setOverrideWindow(e.target.checked)}
                            />
                            <span>تجاوز مهلة الـ ٤٨ ساعة المتبقية بقرار إداري مستعجل</span>
                          </label>
                        )}
                      <button
                        type="button"
                        disabled={decisionSummary.trim().length < 8 || decideMutation.isPending}
                        onClick={handleSubmitDecision}
                        className="rounded-xl bg-[#295b42] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        تسجيل قرار الإدارة
                      </button>
                    </div>
                  )}

                {isStaff && activeDispute.status === 'appealed' && (
                  <div className="space-y-3 rounded-xl border border-[#b4532e]/40 bg-[#fceee8] p-4">
                    <div className="text-xs font-bold text-(--accent-terracotta)">
                      البت النهائي في الاستئناف
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <select
                        aria-label="نتيجة الاستئناف"
                        value={appealOutcome}
                        onChange={(e) =>
                          setAppealOutcome(e.target.value as 'upheld' | 'overturned' | 'modified')
                        }
                        className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                      >
                        <option value="upheld">تأييد القرار السابق</option>
                        <option value="overturned">إلغاء وتعديل القرار</option>
                        <option value="modified">تعديل جزئي للقرار</option>
                      </select>
                      <select
                        aria-label="المعالجة النهائية بعد الاستئناف"
                        value={appealFinalRemedy}
                        onChange={(e) => setAppealFinalRemedy(e.target.value as DisputeRemedy)}
                        className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                      >
                        {DISPUTE_REMEDIES.map((r) => (
                          <option key={r} value={r}>
                            {DISPUTE_REMEDY_LABELS_AR[r]}
                          </option>
                        ))}
                      </select>
                    </div>
                    {isRefundRemedy(appealFinalRemedy) && (
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label="مبلغ الاسترداد النهائي بالشيكل"
                        value={appealRefundShekels}
                        onChange={(e) => setAppealRefundShekels(e.target.value)}
                        placeholder={
                          appealFinalRemedy === 'partial_refund'
                            ? 'مبلغ الاسترداد الجزئي بالشيكل (مطلوب)'
                            : 'مبلغ الاسترداد النهائي بالشيكل (اختياري)'
                        }
                        className="w-full rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                      />
                    )}
                    <textarea
                      aria-label="قرار الاستئناف النهائي"
                      rows={2}
                      value={appealDecisionText}
                      onChange={(e) => setAppealDecisionText(e.target.value)}
                      placeholder="اكتب قرار الاستئناف النهائي..."
                      className="w-full rounded-xl border border-[#c9c1b0] bg-[#ffffff] px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={appealDecisionText.trim().length < 8 || resolveAppealMutation.isPending}
                      onClick={handleSubmitAppealDecision}
                      className="rounded-xl bg-[#b4532e] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      اعتماد القرار النهائي وإغلاق القضية
                    </button>
                  </div>
                )}

                {/* Staff-Only Private Buyer Reliability Panel */}
                {isStaff && detailData?.buyerReliability && (
                  <div className="space-y-3 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#1b211d]">
                        {detailData.buyerReliability.summary.tier === 'normal' ? (
                          <ShieldCheck className="h-4 w-4 text-[#295b42]" aria-hidden="true" />
                        ) : (
                          <ShieldAlert className="h-4 w-4 text-(--accent-terracotta)" aria-hidden="true" />
                        )}
                        <span>سجل موثوقية المشتري الخاص (للإدارة فقط)</span>
                      </div>
                      <span className="rounded-full bg-[#ffffff] px-2.5 py-0.5 text-[11px] font-semibold text-[#1b211d]">
                        {detailData.buyerReliability.summary.tierLabelAr}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] text-[#4c5750]">
                      <div>
                        رفض غير مبرّر / عدم حضور (٩٠ يوماً):{' '}
                        <strong className="text-[#1b211d]">
                          {detailData.buyerReliability.summary.unjustifiedCount90d}
                        </strong>
                      </div>
                      <div>
                        رفض مبرّر (لا يؤثر على الموثوقية):{' '}
                        <strong className="text-[#295b42]">
                          {detailData.buyerReliability.summary.justifiedCount90d}
                        </strong>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <select
                        aria-label="نوع واقعة الموثوقية"
                        value={reliabilityEventType}
                        onChange={(e) => {
                          const next = e.target.value as BuyerReliabilityEventType;
                          setReliabilityEventType(next);
                          setReliabilityFaultSource(
                            next === 'justified_refusal'
                              ? 'seller_misdescription'
                              : next === 'emergency_exception'
                                ? 'external'
                                : 'buyer',
                          );
                        }}
                        className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                      >
                        {BUYER_RELIABILITY_EVENT_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {BUYER_RELIABILITY_EVENT_LABELS_AR[t]}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        aria-label="ملاحظات سجل الموثوقية"
                        value={reliabilityNotes}
                        onChange={(e) => setReliabilityNotes(e.target.value)}
                        placeholder="ملاحظة التوثيق (مثال: عيب غير معلن من البائع)"
                        className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={reliabilityNotes.trim().length < 4 || reliabilityMutation.isPending}
                      onClick={() => reliabilityMutation.mutate()}
                      className="rounded-lg border border-[#295b42] bg-[#ffffff] px-3 py-1.5 text-xs font-semibold text-[#295b42] disabled:opacity-50"
                    >
                      توثيق واقعة الموثوقية
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
