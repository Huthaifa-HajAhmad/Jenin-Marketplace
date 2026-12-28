import { Lock } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { CreateListingForm } from '@web/components/listings/create/CreateListingForm';
import { PayoutSummary } from '@web/components/listings/create/PayoutSummary';
import { useCreateListing } from '@web/components/listings/create/use-create-listing';
import { buttonClass, Card, EmptyState } from '@web/components/ui';
import { isAccountVerified, type AuthUser } from '@web/lib/api';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { useMe } from '@web/lib/use-shell';

/** Mounted only once the account is known, so the form can start from the member's town and saved draft. */
function CreateListingContent({ user }: { user: AuthUser }) {
  const form = useCreateListing(user);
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

export function CreateListingPage() {
  const { data: meData, isLoading: meLoading } = useMe();
  const [searchParams] = useSearchParams();
  const user = meData?.user ?? null;

  if (meLoading) return <p className="text-body text-ink-muted">جاري التحقق من الحساب...</p>;

  if (!user || !isAccountVerified(user)) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          headingLevel={1}
          icon={Lock}
          title="سجّل الدخول لإضافة قطعة"
          action={<Link to={SIGN_IN_AND_RETURN} className={buttonClass({ fullWidthOnMobile: true })}>سجّل الدخول للمتابعة</Link>}
        />
      </Card>
    );
  }

  // A new key starts the form again, so a donation link also works from inside the form.
  return <CreateListingContent key={`${user.id}:${searchParams.get('type') ?? ''}`} user={user} />;
}
