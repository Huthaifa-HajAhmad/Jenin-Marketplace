import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { InvitationList } from '@web/components/admin/InvitationList';
import { InviteLookup } from '@web/components/admin/InviteLookup';
import { InviteShareBox } from '@web/components/admin/InviteShareBox';
import { PhoneConfirmationCard } from '@web/components/admin/PhoneConfirmationCard';
import { Button, Card } from '@web/components/ui';
import { issueAdminInvitation } from '@web/lib/api';
import { invalidateAfterAdminMutation } from '@web/lib/query-keys';

type Props = {
  userId: string | null;
  canManageInvites: boolean;
  showPhoneConfirm: boolean;
  showInvites: boolean;
};

function InvitationsCard({ userId }: { userId: string | null }) {
  const qc = useQueryClient();
  const [issuedUrl, setIssuedUrl] = useState<string | null>(null);
  const issue = useMutation({
    mutationFn: issueAdminInvitation,
    onSuccess: (res) => {
      setIssuedUrl(res.inviteUrl);
      return invalidateAfterAdminMutation(qc);
    },
  });

  return (
    <Card id="queue-invites" aria-labelledby="queue-invites-title" className="min-w-0 scroll-mt-28 space-y-4">
      <h2 id="queue-invites-title" className="m-0 text-heading font-semibold text-ink">
        دعوات المشاركين
      </h2>
      <Button disabled={issue.isPending} onClick={() => issue.mutate()} fullWidthOnMobile>
        {issue.isPending ? 'جاري الإصدار...' : 'إصدار رابط دعوة جديد'}
      </Button>
      <ErrorBanner message={issue.error?.message} />
      {issuedUrl && (
        <div className="space-y-3">
          <NoticeBanner>الرابط يظهر مرة واحدة هنا. شاركه مع مشارك واحد فقط.</NoticeBanner>
          <InviteShareBox inviteUrl={issuedUrl} />
        </div>
      )}
      <InvitationList userId={userId} />
      <InviteLookup />
    </Card>
  );
}

export function PilotOperationsPanel({ userId, canManageInvites, showPhoneConfirm, showInvites }: Props) {
  return (
    <div className="min-w-0 space-y-4">
      {showPhoneConfirm && <PhoneConfirmationCard userId={userId} />}
      {showInvites && canManageInvites && <InvitationsCard userId={userId} />}
    </div>
  );
}
