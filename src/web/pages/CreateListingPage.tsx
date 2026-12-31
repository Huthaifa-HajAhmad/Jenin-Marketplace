import { CheckCircle2, Lock } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { CreateListingForm } from '@web/components/listings/create/CreateListingForm';
import { PayoutSummary } from '@web/components/listings/create/PayoutSummary';
import { useCreateListing } from '@web/components/listings/create/use-create-listing';
import { ShopContact, ShopInfo } from '@web/components/shop/ShopInfo';
import { Button, buttonClass, Card, EmptyState, PageTitle } from '@web/components/ui';
import { isAccountVerified, type AuthUser } from '@web/lib/api';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { useShop } from '@web/lib/shop-api';
import { useMe } from '@web/lib/use-shell';

function ManagedDropoffCard({ listingId, onReset }: { listingId: string; onReset: () => void }) {
  const { shop, contact } = useShop();
  return (
    <Card className="mx-auto max-w-2xl space-y-4">
      <PageTitle icon={CheckCircle2}>تم تسجيل طلب «خلّيها علينا»</PageTitle>
      <p className="text-body text-ink">
        سلّم القطعة في محلنا ليقوم فريقنا بتصويرها وأخذ قياساتها وتفعيل الإعلان. لا تُفرض العمولة إلا عند البيع.
      </p>
      {shop && <ShopInfo shop={shop} />}
      {(contact.phone || contact.whatsapp) && <ShopContact contact={contact} />}
      <div className="flex flex-wrap gap-2">
        <Link to={`/my-listings?listingId=${encodeURIComponent(listingId)}`} className={buttonClass({ fullWidthOnMobile: true })}>متابعة إعلاناتي</Link>
        <Button variant="secondary" onClick={onReset} fullWidthOnMobile>إضافة قطعة أخرى</Button>
      </div>
    </Card>
  );
}

/** Mounted only once the account is known, so the form can start from the member's town and saved draft. */
function CreateListingContent({ user }: { user: AuthUser }) {
  const form = useCreateListing(user);
  if (form.managedSubmittedId) {
    return <ManagedDropoffCard listingId={form.managedSubmittedId} onReset={form.startOver} />;
  }
  return (
    <div className="grid grid-cols-1 gap-cluster max-lg:pb-28 lg:grid-cols-12">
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
