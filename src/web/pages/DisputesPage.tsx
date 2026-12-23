import { Clock, Lock, Scale } from 'lucide-react';
import { Link } from 'react-router-dom';
import { InlineError, InlineNotice } from '@web/components/InlineMessages';
import { ComplaintIntakeCard } from '@web/components/disputes/ComplaintIntakeCard';
import { DisputeCaseDetail } from '@web/components/disputes/DisputeCaseDetail';
import { CaseQueueHeader, DisputeCaseList } from '@web/components/disputes/DisputeCaseQueue';
import { useDisputePage } from '@web/components/disputes/use-dispute-page';
import { Badge, buttonClass, Card, EmptyState } from '@web/components/ui';

/** Shown instead of the page until the user has a confirmed phone number. */
function PhoneRequired() {
  return (
    <div className="space-y-6">
      <header className="flex items-center gap-2.5">
        <Scale className="size-6 shrink-0 text-brand" aria-hidden="true" />
        <h1 className="m-0 text-title font-bold text-ink">الإرجاع والشكاوى</h1>
      </header>
      <Card>
        <EmptyState
          icon={Lock}
          title="تأكيد رقم الهاتف مطلوب"
          action={
            <Link to="/auth" className={buttonClass({ variant: 'primary' })}>
              دخول وتوثيق الهاتف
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
        <h1 className="m-0 text-title font-bold text-ink">الإرجاع والشكاوى</h1>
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
  if (page.me.isLoading) {
    return (
      <p role="status" className="m-0 py-6 text-body text-ink-muted">
        جارٍ التحميل...
      </p>
    );
  }
  if (!page.user?.phoneVerified) return <PhoneRequired />;
  const { notice, errorMsg } = page.feedback;
  return (
    <div className="space-y-6">
      <DisputesHeader />
      {notice && <InlineNotice>{notice}</InlineNotice>}
      {errorMsg && <InlineError>{errorMsg}</InlineError>}
      <ComplaintIntakeCard page={page} />
      <section className="space-y-4">
        <CaseQueueHeader page={page} />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <DisputeCaseList page={page} />
          <DisputeCaseDetail page={page} />
        </div>
      </section>
    </div>
  );
}
