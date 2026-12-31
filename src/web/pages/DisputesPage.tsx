import { useEffect, useRef } from 'react';
import { Clock, Lock, Scale } from 'lucide-react';
import { Link } from 'react-router-dom';
import { InlineError, InlineNotice } from '@web/components/InlineMessages';
import { ComplaintIntakeCard } from '@web/components/disputes/ComplaintIntakeCard';
import { DisputeCaseDetail } from '@web/components/disputes/DisputeCaseDetail';
import { CaseQueueHeader, DisputeCaseList } from '@web/components/disputes/DisputeCaseQueue';
import { useDisputePage } from '@web/components/disputes/use-dispute-page';
import { Badge, buttonClass, Card, EmptyState, PageTitle } from '@web/components/ui';
import { PageLoading } from '@web/components/ui/PageLoading';
import { isAccountVerified } from '@web/lib/auth-api';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { scrollToDeepLink } from '@web/lib/use-scroll-position';

/** Shown instead of the page until the user has a confirmed phone number. */
function PhoneRequired() {
  return (
    <div className="space-y-6">
      <PageTitle icon={Scale}>الإرجاع والشكاوى</PageTitle>
      <Card>
        <EmptyState
          icon={Lock}
          title="سجّل الدخول لفتح شكوى"
          action={
            <Link to={SIGN_IN_AND_RETURN} className={buttonClass({ variant: 'primary' })}>
              سجّل الدخول للمتابعة
            </Link>
          }
        />
      </Card>
    </div>
  );
}

function DisputesHeader() {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <Scale className="size-6 shrink-0 text-brand" aria-hidden="true" />
        <h1 className="text-title font-bold text-ink">الإرجاع والشكاوى</h1>
      </div>
      <Badge tone="neutral" icon={Clock}>
        مهلة الرد{' '}
        <bdi dir="ltr" className="tabular-nums">
          48
        </bdi>{' '}
        ساعة
      </Badge>
    </header>
  );
}

/** Returns and complaints: open a private complaint, follow your cases, and (for staff) decide them. */
export function DisputesPage() {
  const page = useDisputePage();
  const scrolledDisputeRef = useRef<string | null>(null);
  const loadedDisputeId = page.detail.data?.dispute?.id ?? null;
  useEffect(() => {
    if (!page.disputeIdParam || page.effectiveDisputeId !== page.disputeIdParam) return;
    if (loadedDisputeId !== page.disputeIdParam) return;
    if (scrolledDisputeRef.current === page.disputeIdParam) return;
    scrolledDisputeRef.current = page.disputeIdParam;
    scrollToDeepLink(document.getElementById('dispute-detail-panel'));
  }, [page.disputeIdParam, page.effectiveDisputeId, loadedDisputeId]);
  if (page.me.isLoading) {
    return <PageLoading />;
  }
  if (!isAccountVerified(page.user)) return <PhoneRequired />;
  const { notice, errorMsg } = page.feedback;
  return (
    <div className="space-y-section">
      <DisputesHeader />
      {notice && <InlineNotice>{notice}</InlineNotice>}
      {errorMsg && <InlineError>{errorMsg}</InlineError>}
      <ComplaintIntakeCard page={page} />
      <section className="space-y-group">
        <CaseQueueHeader page={page} />
        <div className="grid grid-cols-1 gap-cluster lg:grid-cols-12 lg:gap-section">
          <DisputeCaseList page={page} />
          <DisputeCaseDetail page={page} />
        </div>
      </section>
    </div>
  );
}
