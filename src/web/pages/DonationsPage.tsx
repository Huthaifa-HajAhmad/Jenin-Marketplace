import { Gift, Lock, PlusCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { InlineError, InlineNotice } from '@web/components/InlineMessages';
import { DonationDiscoverySection } from '@web/components/donations/DonationDiscoverySection';
import { MyDonationsSection } from '@web/components/donations/MyDonationsSection';
import { useDonationsPage, type DonationsPageState } from '@web/components/donations/use-donations-page';
import { Button, buttonClass, Card, EmptyState, Money, Segmented } from '@web/components/ui';
import { PageLoading } from '@web/components/ui/PageLoading';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';

function DonationsHeader({ isVerified }: { isVerified: boolean }) {
  return (
    <header className="space-y-related rounded-card bg-donation-soft p-card-pad sm:p-section">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Gift className="size-6 shrink-0 text-donation" aria-hidden="true" />
          <h1 className="text-title font-bold text-ink">التبرعات الخاصة</h1>
        </div>
        {isVerified && (
          <Link to="/sell?type=donation" className={buttonClass({ variant: 'primary', size: 'sm' })}>
            <PlusCircle className="size-4" aria-hidden="true" />
            <span>أضف قطعة للتبرع</span>
          </Link>
        )}
      </div>
      <p className="text-body text-ink-muted">
        جميع القطع مجانية (<Money agorot={0} />) بدون عمولة، ويختار المتبرع المستفيد بسرية تامة دون قوائم علنية.
      </p>
    </header>
  );
}

function PhoneRequired() {
  return (
    <Card>
      <EmptyState
        icon={Lock}
        title="سجّل الدخول لعرض التبرعات الخاصة"
        action={
          <Link to={SIGN_IN_AND_RETURN} className={buttonClass({ variant: 'primary' })}>
            سجّل الدخول للمتابعة
          </Link>
        }
      />
    </Card>
  );
}

function TabContent({ page }: { page: DonationsPageState }) {
  const { mutations } = page;
  if (page.tab === 'discover') {
    return (
      <div className="space-y-4">
        {page.discovery.isError && (
          <Card className="space-y-3">
            <ErrorBanner message={page.discovery.error.message} />
            <Button size="sm" variant="secondary" onClick={() => void page.discovery.refetch()}>إعادة المحاولة</Button>
          </Card>
        )}
        <DonationDiscoverySection
          items={page.items}
          focusedItem={page.focusedItem}
          searchQuery={page.searchQuery}
          selectedCategory={page.selectedCategory}
          isLoading={page.discovery.isLoading}
          isSubmitting={mutations.createRequest.isPending}
          onSearchChange={page.setSearchQuery}
          onCategoryChange={page.setSelectedCategory}
          onSelectListing={page.selectListing}
          onSubmitRequest={(listingId, payload) => mutations.createRequest.mutateAsync({ listingId, payload })}
        />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {page.myActivity.isError && (
        <Card className="space-y-3">
          <ErrorBanner message={page.myActivity.error.message} />
          <Button size="sm" variant="secondary" onClick={() => void page.myActivity.refetch()}>إعادة المحاولة</Button>
        </Card>
      )}
      <MyDonationsSection
        myDonationListings={page.myActivity.data?.myDonationListings ?? []}
        myRequests={page.myActivity.data?.myRequests ?? []}
        highlightRequestId={page.requestIdParam}
        isMutating={mutations.isMutating}
        onSelectRecipient={(requestId, donorNoteAr) => mutations.selectRecipient.mutateAsync({ requestId, donorNoteAr })}
        onDeclineRequest={(requestId) => mutations.decline.mutate(requestId)}
        onReleaseReservation={(requestId) => mutations.release.mutate(requestId)}
        onCancelRequest={(requestId) => mutations.cancel.mutate(requestId)}
        onCompleteHandover={(requestId, handoverNoteAr) => mutations.complete.mutateAsync({ requestId, handoverNoteAr })}
      />
    </div>
  );
}

function DonationsBody({ page }: { page: DonationsPageState }) {
  const { notice, errorMsg } = page.mutations.feedback;
  return (
    <>
      {notice && <InlineNotice>{notice}</InlineNotice>}
      {errorMsg && <InlineError>{errorMsg}</InlineError>}
      {page.listingIdParam && page.focusedDetail.isError && <InlineError>التبرع المطلوب غير متاح أو أُغلق.</InlineError>}
      <Segmented
        mode="tabs"
        label="أقسام التبرعات"
        value={page.tab}
        onChange={page.changeTab}
        options={[
          { value: 'discover', label: 'التبرعات المتاحة' },
          { value: 'mine', label: 'تبرعاتي وطلباتي' },
        ]}
      />
      <TabContent page={page} />
    </>
  );
}

/** Private donations: free items, requested in private, with the donor choosing who receives them. */
export function DonationsPage() {
  const page = useDonationsPage();
  return (
    <div className="space-y-section">
      <DonationsHeader isVerified={page.isVerified} />
      {page.me.isLoading ? <PageLoading /> : !page.isVerified ? (
        <PhoneRequired />
      ) : (
        <DonationsBody page={page} />
      )}
    </div>
  );
}
