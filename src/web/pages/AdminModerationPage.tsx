import { Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AdminDashboard } from '@web/components/admin/AdminDashboard';
import { Card, EmptyState, buttonClass } from '@web/components/ui';
import { useAccount } from '@web/lib/use-account';

/** The staff dashboard. Everyone else sees a short notice with a way back. */
export function AdminModerationPage() {
  const { me, user, isStaff } = useAccount();

  if (me.isLoading) return <p className="text-body text-ink-muted">جاري التحميل...</p>;
  if (!user || !isStaff || !me.data) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          headingLevel={1}
          icon={Lock}
          title="لوحة الإدارة"
          description="هذه الصفحة لفريق الإدارة فقط"
          action={user ? <Link to="/" className={buttonClass()}>تصفّح القطع</Link> : <Link to="/auth" className={buttonClass()}>دخول</Link>}
        />
      </Card>
    );
  }
  return <AdminDashboard me={me.data} user={user} />;
}
