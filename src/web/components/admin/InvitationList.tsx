import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorBanner } from '@web/components/admin/Banners';
import { Badge, Button, Segmented, type BadgeTone } from '@web/components/ui';
import { formatPalestineDateTime } from '@web/lib/formatters';
import { fetchAdminInvitations, revokeInvitationById, type AdminInvitationRow } from '@web/lib/pilot-ops-api';
import { invalidateAfterAdminMutation, queryKeys } from '@web/lib/query-keys';

type Filter = 'unclaimed' | 'all';

const STATUS: Record<AdminInvitationRow['status'], { label: string; tone: BadgeTone }> = {
  active: { label: 'غير مستخدمة', tone: 'brand' },
  used: { label: 'مستخدمة', tone: 'info' },
  revoked: { label: 'مسحوبة', tone: 'danger' },
  expired: { label: 'منتهية', tone: 'neutral' },
};

function InvitationRowItem({
  invitation,
  isBusy,
  onRevoke,
}: {
  invitation: AdminInvitationRow;
  isBusy: boolean;
  onRevoke: (id: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const status = STATUS[invitation.status];
  const canRevoke = invitation.status === 'active' || invitation.status === 'used';
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1 text-caption text-ink-muted [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={status.tone}>{status.label}</Badge>
          {invitation.note && <span className="text-ink">{invitation.note}</span>}
        </div>
        {invitation.claimedAlias && (
          <div className="text-ink">
            {invitation.claimedAlias}
            {invitation.claimedPhoneMasked && <> · <bdi dir="ltr">{invitation.claimedPhoneMasked}</bdi></>}
          </div>
        )}
        <div>
          أُنشئت {formatPalestineDateTime(invitation.createdAt)}
          {invitation.status === 'active' && <> · تنتهي {formatPalestineDateTime(invitation.expiresAt)}</>}
        </div>
      </div>
      {canRevoke &&
        (confirming ? (
          <div className="flex gap-2" role="group" aria-label="تأكيد سحب الدعوة">
            <Button variant="secondary" size="sm" disabled={isBusy} onClick={() => setConfirming(false)}>
              إلغاء
            </Button>
            <Button variant="danger" size="sm" disabled={isBusy} onClick={() => onRevoke(invitation.id)}>
              تأكيد السحب
            </Button>
          </div>
        ) : (
          <Button variant="secondary" size="sm" disabled={isBusy} onClick={() => setConfirming(true)}>
            سحب
          </Button>
        ))}
    </li>
  );
}

export function InvitationList({ userId }: { userId: string | null }) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>('unclaimed');
  const [limit, setLimit] = useState(6);
  const { data } = useQuery({
    queryKey: [...queryKeys.adminInvitations(), userId],
    queryFn: fetchAdminInvitations,
  });
  const revoke = useMutation({
    mutationFn: revokeInvitationById,
    onSuccess: () => invalidateAfterAdminMutation(qc),
  });
  const items = (data?.items ?? []).filter((item) => filter === 'all' || item.status === 'active');

  return (
    <div className="space-y-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-subhead font-semibold text-ink">الدعوات الصادرة</h3>
        <Segmented
          label="تصفية الدعوات"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'unclaimed', label: 'غير مستخدمة' },
            { value: 'all', label: 'الكل' },
          ]}
        />
      </div>
      {items.length === 0 ? (
        <p className="text-caption text-ink-muted">لا توجد دعوات في هذه القائمة.</p>
      ) : (
        <ul className="list-none divide-y divide-line p-0">
          {items.slice(0, limit).map((invitation) => (
            <InvitationRowItem
              key={invitation.id}
              invitation={invitation}
              isBusy={revoke.isPending}
              onRevoke={(id) => revoke.mutate(id)}
            />
          ))}
        </ul>
      )}
      {items.length > limit && (
        <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + 10)} fullWidthOnMobile>
          عرض المزيد
        </Button>
      )}
      <ErrorBanner message={revoke.error?.message} />
    </div>
  );
}
