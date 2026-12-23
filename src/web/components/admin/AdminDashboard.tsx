import { useState } from 'react';
import { collapsibleQueues, queueChips } from '@web/components/admin/admin-queue-layout';
import { InspectionsQueue } from '@web/components/admin/InspectionsQueue';
import { ListingsQueue, type ModerationStatus } from '@web/components/admin/ListingsQueue';
import { MerchantsQueue, ReportsQueue } from '@web/components/admin/MerchantsAndReportsQueues';
import { OrdersQueue } from '@web/components/admin/OrdersQueue';
import { EmptyQueuesRow, QueueSummary } from '@web/components/admin/QueueSummary';
import { ReviewModerationSection } from '@web/components/admin/ReviewModerationSection';
import { SettlementsQueue } from '@web/components/admin/SettlementsQueue';
import { SystemStatusCard } from '@web/components/admin/SystemStatusCard';
import { useAdminQueues } from '@web/components/admin/use-admin-queues';
import { PaymentReview } from '@web/components/PaymentReview';
import { PilotOperationsPanel } from '@web/components/PilotOperationsPanel';
import type { AuthUser, fetchMe } from '@web/lib/api';
import { useNavCounts } from '@web/lib/use-shell';

type Me = Awaited<ReturnType<typeof fetchMe>>;

/** All staff queues on one page, with counters that jump to each section. Shown only to staff. */
export function AdminDashboard({ me, user }: { me: Me; user: AuthUser }) {
  const [listingStatus, setListingStatus] = useState<ModerationStatus>('pending_review');
  const userId = user.id;
  const { data: counts } = useNavCounts(userId);
  const queues = useAdminQueues(userId, listingStatus);
  const staffReceipts = Boolean(me.staffReceipts);
  const showPhoneConfirm = Boolean(me.staffWhatsapp);
  const collapsible = collapsibleQueues(queues);
  const visible = collapsible.filter((queue) => queue.total > 0);
  const chips = queueChips({ queues, counts: counts?.adminQueues, listingStatus, showPhoneConfirm, visible });
  const isShown = (id: string) => visible.some((queue) => queue.id === id);

  return (
    <div className="space-y-4">
      <h1 className="text-title font-bold text-ink">لوحة الإدارة</h1>
      <SystemStatusCard userId={userId} />
      <QueueSummary chips={chips} />

      {(showPhoneConfirm || Boolean(me.inviteOnly)) && (
        <PilotOperationsPanel
          userId={userId}
          canManageInvites={user.role === 'admin'}
          showPhoneConfirm={showPhoneConfirm}
          showInvites={Boolean(me.inviteOnly)}
        />
      )}

      <ListingsQueue status={listingStatus} onStatusChange={setListingStatus} items={queues.listingItems} />
      {isShown('queue-merchants') && <MerchantsQueue items={queues.merchantItems} />}
      {isShown('queue-reports') && <ReportsQueue items={queues.reportItems} />}
      {isShown('queue-inspections') && (
        <InspectionsQueue items={queues.inspectionItems} staffReceipts={staffReceipts} userId={userId} />
      )}
      {isShown('queue-orders') && <OrdersQueue orders={queues.orderItems} staffReceipts={staffReceipts} />}
      <EmptyQueuesRow names={collapsible.filter((q) => q.total === 0).map((q) => q.label)} />

      <SettlementsQueue data={queues.settlements} staffReceipts={staffReceipts} />
      <ReviewModerationSection userId={userId} />
      <PaymentReview key={user.id} userId={user.id} canDecide={user.role === 'admin'} />
    </div>
  );
}
