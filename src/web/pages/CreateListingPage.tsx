import { Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CreateListingForm } from '@web/components/listings/create/CreateListingForm';
import { PayoutSummary } from '@web/components/listings/create/PayoutSummary';
import { useCreateListing } from '@web/components/listings/create/use-create-listing';
import { buttonClass, Card, EmptyState } from '@web/components/ui';
import { useMe } from '@web/lib/use-shell';

export function CreateListingPage() {
  const { data: meData, isLoading: meLoading } = useMe();
  const user = meData?.user ?? null;
  const form = useCreateListing(user?.area);

  if (meLoading) return <p className="text-body text-ink-muted">جاري التحقق من الحساب...</p>;

  if (!user?.phoneVerified) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          headingLevel={1}
          icon={Lock}
          title="أكّد رقم هاتفك لإضافة قطعة"
          action={<Link to="/auth" className={buttonClass({ fullWidthOnMobile: true })}>دخول وتوثيق الهاتف</Link>}
        />
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 max-lg:pb-28 lg:grid-cols-12">
      <CreateListingForm form={form} isShop={user.isApprovedMerchant} />

      <div className="lg:col-span-4">
        <PayoutSummary
          isDonation={!form.isSale}
          serviceMode={form.draft.serviceMode}
          proceeds={form.proceeds}
          discount={form.discount}
          hasPrice={form.hasPrice}
        />
      </div>
    </div>
  );
}
