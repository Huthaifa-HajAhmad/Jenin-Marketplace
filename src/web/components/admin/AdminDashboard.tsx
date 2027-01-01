import { useState } from 'react';
import { ClipboardCheck, RefreshCw } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { adminTabCounts, collapsibleQueues, queueChips, type AdminTab } from '@web/components/admin/admin-queue-layout';
import { AdminsCard } from '@web/components/admin/AdminsCard';
import { StorefrontPreview } from '@web/components/admin/StorefrontPreview';
import { ErrorBanner } from '@web/components/admin/Banners';
import { CourierCashQueue } from '@web/components/admin/CourierCashQueue';
import { DeliveryFeeCard } from '@web/components/admin/DeliveryFeeCard';
import { DonationDeliveriesQueue } from '@web/components/admin/DonationDeliveriesQueue';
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
import { Button, PageTitle, Segmented } from '@web/components/ui';
import type { AuthUser, fetchMe } from '@web/lib/api';
import { useNavCounts } from '@web/lib/use-shell';

type Me = Awaited<ReturnType<typeof fetchMe>>;

function TabLabel({ text, count }: { text: string; count: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span>{text}</span>
      {count > 0 && (
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-micro font-semibold text-white tabular-nums">
          {count}
        </span>
      )}
    </span>
  );
}

/** 3-tab staff workspace synced with ?tab=ops|finance|team. */
export function AdminDashboard({ me, user }: { me: Me; user: AuthUser }) {
  const [listingStatus, setListingStatus] = useState<ModerationStatus>('pending_review');
  const [searchParams, setSearchParams] = useSearchParams();
  // Present when staff tapped the link inside a visitor's WhatsApp message.
  const linkedReference = searchParams.get('request') ?? '';
  const rawTab = searchParams.get('tab');
  const tab: AdminTab = rawTab === 'finance' || rawTab === 'team' || rawTab === 'ops'
    ? rawTab
    : linkedReference ? 'team' : 'ops';
  const setTab = (next: AdminTab) => {
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  const userId = user.id;
  const isAdmin = user.role === 'admin';
  const { data: counts } = useNavCounts(userId);
  const queues = useAdminQueues(userId, listingStatus);
  const staffReceipts = Boolean(me.staffReceipts);
  const showPhoneConfirm = Boolean(me.staffWhatsapp);
  const phoneRequests = usePhoneRequests(userId, showPhoneConfirm);
  const waitingPhones = showPhoneConfirm ? (phoneRequests.data?.items.length ?? 0) : undefined;
  const collapsible = collapsibleQueues(queues);
  const visible = collapsible.filter((queue) => queue.total > 0);
  const tabCounts = adminTabCounts({ queues, counts: counts?.adminQueues, listingStatus, waitingPhones });
  const chips = queueChips({ tab, queues, counts: counts?.adminQueues, listingStatus, waitingPhones, visible });
  const phoneCard = showPhoneConfirm && (
    <PhoneConfirmationCard key={linkedReference} userId={userId} linkedReference={linkedReference} isAdminViewer={isAdmin} />
  );
  const isShown = (id: string) => visible.some((queue) => queue.id === id);

  return (
    <div className="space-y-cluster">
      <div className="flex flex-wrap items-center justify-between gap-related">
        <PageTitle icon={ClipboardCheck}>لوحة الإدارة</PageTitle>
        <Button size="sm" variant="secondary" disabled={queues.isFetching} onClick={queues.refreshAll}>
          <RefreshCw className={`size-4 ${queues.isFetching ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
          تحديث
        </Button>
      </div>
      {queues.errorMessage && (
        <div className="space-y-2">
          <ErrorBanner message={queues.errorMessage} />
          <Button size="sm" variant="secondary" onClick={queues.refreshAll}>إعادة المحاولة</Button>
        </div>
      )}
      {linkedReference && tab !== 'team' && phoneCard}
      <Segmented<AdminTab>
        mode="tabs"
        label="أقسام لوحة الإدارة"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'ops', tabId: 'admin-tab-ops', panelId: 'admin-panel-ops', label: <TabLabel text="التشغيل اليومي" count={tabCounts.ops} /> },
          { value: 'finance', tabId: 'admin-tab-finance', panelId: 'admin-panel-finance', label: <TabLabel text="الصندوق والتسويات" count={tabCounts.finance} /> },
          { value: 'team', tabId: 'admin-tab-team', panelId: 'admin-panel-team', label: <TabLabel text="إعدادات المحل والفريق" count={tabCounts.team} /> },
        ]}
      />
      <QueueSummary chips={chips} />

      <div id="admin-panel-ops" role="tabpanel" aria-labelledby="admin-tab-ops" hidden={tab !== 'ops'} className="motion-safe:animate-in motion-safe:fade-in-0 duration-180 space-y-cluster">
        {tab === 'ops' && (
          <>
            <ListingsQueue status={listingStatus} onStatusChange={setListingStatus} items={queues.listingItems} />
            {isShown('queue-inspections') && (
              <InspectionsQueue items={queues.inspectionItems} staffReceipts={staffReceipts} userId={userId} />
            )}
            {isShown('queue-orders') && <OrdersQueue open={queues.openOrders} finished={queues.finishedOrders} staffReceipts={staffReceipts} />}
            {isShown('queue-donation-deliveries') && <DonationDeliveriesQueue items={queues.donationDeliveryItems} />}
            {isShown('queue-reports') && <ReportsQueue items={queues.reportItems} />}
            <EmptyQueuesRow names={collapsible.filter((q) => q.total === 0).map((q) => q.label)} />
          </>
        )}
      </div>

      <div id="admin-panel-finance" role="tabpanel" aria-labelledby="admin-tab-finance" hidden={tab !== 'finance'} className="motion-safe:animate-in motion-safe:fade-in-0 duration-180 space-y-cluster">
        {tab === 'finance' && (
          <>
            {queues.courierCashItems.length > 0 && <CourierCashQueue items={queues.courierCashItems} />}
            <SettlementsQueue data={queues.settlements} staffReceipts={staffReceipts} />
            <PaymentReview key={user.id} userId={user.id} canDecide={isAdmin} />
          </>
        )}
      </div>

      <div id="admin-panel-team" role="tabpanel" aria-labelledby="admin-tab-team" hidden={tab !== 'team'} className="motion-safe:animate-in motion-safe:fade-in-0 duration-180 space-y-cluster">
        {tab === 'team' && (
          <>
            {phoneCard}
            {queues.merchantItems.length > 0 && <MerchantsQueue items={queues.merchantItems} />}
            <ReviewModerationSection userId={userId} />
            {isAdmin && <ShopDetailsCard />}
            {isAdmin && <StorefrontPreview />}
            {isAdmin && <DeliveryFeeCard userId={userId} />}
            {isAdmin && <AdminsCard userId={userId} />}
            {isAdmin && <InvitationsCard userId={userId} inviteOnly={Boolean(me.inviteOnly)} />}
            {isAdmin && <SystemStatusCard userId={userId} />}
          </>
        )}
      </div>
    </div>
  );
}
