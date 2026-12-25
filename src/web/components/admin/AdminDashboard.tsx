import { useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { collapsibleQueues, queueChips } from '@web/components/admin/admin-queue-layout';
import { AdminsCard } from '@web/components/admin/AdminsCard';
import { CourierCashQueue } from '@web/components/admin/CourierCashQueue';
import { InspectionsQueue } from '@web/components/admin/InspectionsQueue';
import { InvitationsCard } from '@web/components/admin/InvitationsCard';
import { ListingsQueue, type ModerationStatus } from '@web/components/admin/ListingsQueue';
import { MerchantsQueue, ReportsQueue } from '@web/components/admin/MerchantsAndReportsQueues';
import { OrdersQueue } from '@web/components/admin/OrdersQueue';
import { PhoneConfirmationCard } from '@web/components/admin/PhoneConfirmationCard';
import { EmptyQueuesRow, QueueSummary } from '@web/components/admin/QueueSummary';
import { ReviewModerationSection } from '@web/components/admin/ReviewModerationSection';
import { SettlementsQueue } from '@web/components/admin/SettlementsQueue';
import { ShopDetailsCard } from '@web/components/admin/ShopDetailsCard';
import { SystemStatusCard } from '@web/components/admin/SystemStatusCard';
import { useAdminQueues } from '@web/components/admin/use-admin-queues';
import { usePhoneRequests } from '@web/components/admin/use-phone-requests';
import { PaymentReview } from '@web/components/PaymentReview';
import { PageTitle } from '@web/components/ui';
import type { AuthUser, fetchMe } from '@web/lib/api';
import { useNavCounts } from '@web/lib/use-shell';

type Me = Awaited<ReturnType<typeof fetchMe>>;

/** All staff queues on one page, with counters that jump to each section. Shown only to staff. */
export function AdminDashboard({ me, user }: { me: Me; user: AuthUser }) {
  const [listingStatus, setListingStatus] = useState<ModerationStatus>('pending_review');
  const [searchParams] = useSearchParams();
  // Present when staff tapped the link inside a visitor's WhatsApp message.
  const linkedReference = searchParams.get('request') ?? '';
  const userId = user.id;
  const { data: counts } = useNavCounts(userId);
  const queues = useAdminQueues(userId, listingStatus);
  const staffReceipts = Boolean(me.staffReceipts);
  const showPhoneConfirm = Boolean(me.staffWhatsapp);
  const phoneRequests = usePhoneRequests(userId, showPhoneConfirm);
  const waitingPhones = showPhoneConfirm ? (phoneRequests.data?.items.length ?? 0) : undefined;
  const collapsible = collapsibleQueues(queues);
  const visible = collapsible.filter((queue) => queue.total > 0);
  const chips = queueChips({ queues, counts: counts?.adminQueues, listingStatus, waitingPhones, visible });
  // Another link starts a clean card, without the answer to the previous request.
  const phoneCard = showPhoneConfirm && <PhoneConfirmationCard key={linkedReference} userId={userId} linkedReference={linkedReference} />;
  const isShown = (id: string) => visible.some((queue) => queue.id === id);

  return (
    <div className="space-y-4">
      <PageTitle icon={ClipboardCheck}>لوحة الإدارة</PageTitle>
      {linkedReference && phoneCard}
      <SystemStatusCard userId={userId} />
      <QueueSummary chips={chips} />

      {!linkedReference && phoneCard}
      {user.role === 'admin' && <ShopDetailsCard />}
      {user.role === 'admin' && <AdminsCard userId={userId} />}
      {me.inviteOnly && user.role === 'admin' && <InvitationsCard userId={userId} />}

      <ListingsQueue status={listingStatus} onStatusChange={setListingStatus} items={queues.listingItems} />
      {isShown('queue-merchants') && <MerchantsQueue items={queues.merchantItems} />}
      {isShown('queue-reports') && <ReportsQueue items={queues.reportItems} />}
      {isShown('queue-inspections') && (
        <InspectionsQueue items={queues.inspectionItems} staffReceipts={staffReceipts} userId={userId} />
      )}
      {isShown('queue-orders') && <OrdersQueue open={queues.openOrders} finished={queues.finishedOrders} staffReceipts={staffReceipts} />}
      {isShown('queue-courier-cash') && <CourierCashQueue items={queues.courierCashItems} />}
      <EmptyQueuesRow names={collapsible.filter((q) => q.total === 0).map((q) => q.label)} />

      <SettlementsQueue data={queues.settlements} staffReceipts={staffReceipts} />
      <ReviewModerationSection userId={userId} />
      <PaymentReview key={user.id} userId={user.id} canDecide={user.role === 'admin'} />
    </div>
  );
}
