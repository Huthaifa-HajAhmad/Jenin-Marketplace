import { Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AdminDashboard } from '@web/components/admin/AdminDashboard';
import { Card, EmptyState, buttonClass } from '@web/components/ui';
import { PageLoading } from '@web/components/ui/PageLoading';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { useAccount } from '@web/lib/use-account';

/** The staff dashboard. Everyone else sees a short notice with a way back. */
export function AdminModerationPage() {
  const { me, user, isStaff } = useAccount();

  if (me.isLoading) return <PageLoading />;
  if (!user || !isStaff || !me.data) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          headingLevel={1}
          icon={Lock}
          title="لوحة الإدارة"
          description="هذه الصفحة لفريق الإدارة فقط"
          action={user ? <Link to="/" className={buttonClass()}>تصفّح القطع</Link> : <Link to={SIGN_IN_AND_RETURN} className={buttonClass()}>دخول</Link>}
        />
      </Card>
    );
  }
  return <AdminDashboard me={me.data} user={user} />;
}
