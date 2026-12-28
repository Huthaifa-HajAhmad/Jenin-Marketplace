import { useState } from 'react';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { useInviteLookup, type InviteLookupState } from '@web/components/admin/use-invite-lookup';
import { Button, Field, Input } from '@web/components/ui';
import type { AdminInviteLookupItem } from '@web/lib/api';
import { ROLE_LABELS_AR, labelOrFallback } from '@web/lib/formatters';

function PhoneSearchForm({ lookup: { phone, setPhone, lookup, busy } }: { lookup: InviteLookupState }) {
  return (
    <form
      className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        if (phone.trim()) lookup.mutate();
      }}
    >
      <Field label="البحث برقم الهاتف" className="min-w-0 flex-1">
        {(control) => (
          <Input
            {...control}
            type="tel"
            dir="ltr"
            autoComplete="off"
            placeholder="+970 599 123 456"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        )}
      </Field>
      <Button type="submit" variant="secondary" disabled={busy || !phone.trim()} fullWidthOnMobile>
        بحث
      </Button>
    </form>
  );
}

function InviteDetails({ item }: { item: AdminInviteLookupItem }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-tile bg-sunken p-3 text-caption [overflow-wrap:anywhere]">
      <dt className="text-ink-muted">الاسم</dt>
      <dd className="text-ink">
        {item.aliasName} ({labelOrFallback(ROLE_LABELS_AR, item.role)})
      </dd>
      <dt className="text-ink-muted">الهاتف</dt>
      <dd className="text-ink"><bdi dir="ltr">{item.phoneE164}</bdi></dd>
      <dt className="text-ink-muted">الحالة</dt>
      <dd className="text-ink">{item.access === 'invited' ? 'مدعو ونشط' : 'مسحوب أو بدون دعوة'}</dd>
    </dl>
  );
}

/** Deleting a withdrawn participant's account takes a second, confirming tap. */
function DeleteWithdrawnAccount({ item, lookup }: { item: AdminInviteLookupItem; lookup: InviteLookupState }) {
  const { busy, confirmingDelete, setConfirmingDelete, deleteUser } = lookup;
  if (!confirmingDelete) {
    return (
      <Button variant="danger" disabled={busy} onClick={() => setConfirmingDelete(true)} fullWidthOnMobile>
        حذف الحساب المسحوب
      </Button>
    );
  }
  return (
    <div className="grid gap-2 sm:flex" role="group" aria-label="تأكيد حذف الحساب المسحوب">
      <Button variant="secondary" disabled={busy} onClick={() => setConfirmingDelete(false)} fullWidthOnMobile>
        إلغاء الحذف
      </Button>
      <Button variant="danger" disabled={busy} onClick={() => deleteUser.mutate(item.phoneE164)} fullWidthOnMobile>
        تأكيد حذف الحساب المسحوب
      </Button>
    </div>
  );
}

/** Finds one participant by phone number, then withdraws their invitation or deletes a withdrawn account. */
export function InviteLookup() {
  const lookup = useInviteLookup();
  const { item, busy, revoke, notice } = lookup;
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  return (
    <div className="space-y-3 border-t border-line pt-4">
      <PhoneSearchForm lookup={lookup} />

      {item && <InviteDetails item={item} />}

      {item?.invitationId && (
        confirmRevoke ? (
          <div className="grid gap-2 sm:flex" role="group" aria-label="تأكيد سحب الدعوة">
            <Button variant="secondary" disabled={busy} onClick={() => setConfirmRevoke(false)} fullWidthOnMobile>
              تراجع
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                setConfirmRevoke(false);
                revoke.mutate(item.invitationId!);
              }}
              fullWidthOnMobile
            >
              تأكيد سحب الدعوة
            </Button>
          </div>
        ) : (
          <Button variant="danger" disabled={busy} onClick={() => setConfirmRevoke(true)} fullWidthOnMobile>
            سحب الدعوة
          </Button>
        )
      )}
      {item && item.role === 'user' && !item.invitationId && <DeleteWithdrawnAccount item={item} lookup={lookup} />}

      {notice && <NoticeBanner>{notice}</NoticeBanner>}
      <ErrorBanner message={lookup.error?.message} />
    </div>
  );
}
