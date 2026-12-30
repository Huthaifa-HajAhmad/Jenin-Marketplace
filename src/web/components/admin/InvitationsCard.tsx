import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { InvitationList } from '@web/components/admin/InvitationList';
import { InviteLookup } from '@web/components/admin/InviteLookup';
import { InviteShareBox } from '@web/components/admin/InviteShareBox';
import { Button, Card, Disclosure, SwitchRow } from '@web/components/ui';
import { issueAdminInvitation, updateAdminInviteMode, type fetchMe } from '@web/lib/api';
import { invalidateAfterAdminMutation, queryKeys } from '@web/lib/query-keys';

/** Switch registration between open and invite-only, and manage invitation links. */
export function InvitationsCard({ userId, inviteOnly }: { userId: string | null; inviteOnly: boolean }) {
  const qc = useQueryClient();
  const [issuedUrl, setIssuedUrl] = useState<string | null>(null);
  const toggleMode = useMutation({
    mutationFn: updateAdminInviteMode,
    onSuccess: (res) => {
      if (!res.inviteOnly) setIssuedUrl(null);
      qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (old) => {
        if (!old) return old;
        if (res.inviteOnly) return { ...old, inviteOnly: true };
        const next = { ...old };
        delete next.inviteOnly;
        return next;
      });
      return invalidateAfterAdminMutation(qc);
    },
  });
  const issue = useMutation({
    mutationFn: issueAdminInvitation,
    onSuccess: (res) => {
      setIssuedUrl(res.inviteUrl);
      return invalidateAfterAdminMutation(qc);
    },
  });

  return (
    <Card id="queue-invites" aria-labelledby="queue-invites-title" className="min-w-0 scroll-mt-28 space-y-4">
      <h2 id="queue-invites-title" className="text-heading font-semibold text-ink">
        التسجيل والدعوات
      </h2>
      <SwitchRow
        label="قصر التسجيل الجديد على روابط الدعوة"
        description={
          inviteOnly
            ? 'التسجيل الجديد متاح فقط لمن يحمل رابط دعوة صالحاً. الأعضاء المسجّلون والإدارة يدخلون مباشرة.'
            : 'التسجيل مفتوح للجميع عبر حساب Google أو رقم الهاتف بدون رابط دعوة.'
        }
        checked={inviteOnly}
        disabled={toggleMode.isPending}
        onChange={(next) => toggleMode.mutate(next)}
      />
      <ErrorBanner message={toggleMode.error?.message} />
      {inviteOnly && (
        <>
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
        </>
      )}
      {!inviteOnly && (
        <Disclosure label="سجل الدعوات السابقة">
          <InvitationList userId={userId} />
        </Disclosure>
      )}
      <Disclosure label="البحث عن دعوة أو مشترك برقم الهاتف">
        <InviteLookup />
      </Disclosure>
    </Card>
  );
}
