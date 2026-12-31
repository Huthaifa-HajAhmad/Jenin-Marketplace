import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Lock, Wallet } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { FinancialLog } from '@web/components/statement/FinancialLog';
import { PayoutMethodCard } from '@web/components/statement/PayoutMethodCard';
import { PayableCard, RecoverableNotice, StatementTiles } from '@web/components/statement/StatementSummary';
import { Card, EmptyState, PageTitle, buttonClass } from '@web/components/ui';
import { PageLoading } from '@web/components/ui/PageLoading';
import { fetchSellerStatement } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { useAccount } from '@web/lib/use-account';
import { scrollToDeepLink } from '@web/lib/use-scroll-position';

export function SellerStatementPage() {
  const [searchParams] = useSearchParams();
  const settlementId = searchParams.get('settlementId');
  const { me, userId, verified } = useAccount();
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.sellerStatement(userId),
    queryFn: fetchSellerStatement,
    enabled: verified,
  });
  useEffect(() => {
    if (!settlementId || !data) return;
    scrollToDeepLink(document.getElementById(`payout-${settlementId}`));
  }, [settlementId, data]);

  if (me.isLoading) return <PageLoading />;
  if (!verified) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          headingLevel={1}
          icon={Lock}
          title="كشف الحساب"
          action={<Link to={SIGN_IN_AND_RETURN} className={buttonClass()}>سجّل الدخول للمتابعة</Link>}
        />
      </Card>
    );
  }
  if (error) return <ErrorBanner message={error.message} />;
  if (isLoading || !data) return <p role="status" className="text-body text-ink-muted">جاري تحميل كشف الحساب...</p>;

  return (
    <div className="space-y-cluster">
      <PageTitle icon={Wallet}>كشف الحساب</PageTitle>
      <RecoverableNotice summary={data.summary} />
      <PayableCard eligiblePayableAgorot={data.summary.eligiblePayableAgorot} />
      <StatementTiles data={data} />
      <PayoutMethodCard data={data} cashOnly={me.data?.pilotPayments === 'cash_only'} userId={userId} />
      <FinancialLog data={data} highlightSettlementId={settlementId} />
    </div>
  );
}
