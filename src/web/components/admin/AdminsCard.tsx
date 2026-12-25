import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminMember, AdminsResponse } from '@shared/contracts/admins';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { Badge, Button, Card, Field, Input } from '@web/components/ui';
import { addAdmin, fetchAdmins, removeAdmin } from '@web/lib/admins-api';
import { formatInternationalPhone } from '@web/lib/formatters';
import { queryKeys } from '@web/lib/query-keys';

/** Removing takes a second, confirming tap. */
function RemoveButtons({ admin, isBusy, onRemove }: { admin: AdminMember; isBusy: boolean; onRemove: () => void }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <Button variant="secondary" size="sm" aria-label={`إزالة ${admin.name} من الإدارة`} disabled={isBusy} onClick={() => setConfirming(true)}>
        إزالة
      </Button>
    );
  }
  return (
    <div className="flex gap-2" role="group" aria-label={`تأكيد إزالة ${admin.name}`}>
      <Button variant="secondary" size="sm" disabled={isBusy} onClick={() => setConfirming(false)}>إلغاء</Button>
      <Button variant="danger" size="sm" disabled={isBusy} onClick={onRemove}>تأكيد الإزالة</Button>
    </div>
  );
}

function AdminRow({ admin, isBusy, onRemove }: { admin: AdminMember; isBusy: boolean; onRemove: () => void }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-2 text-subhead font-semibold text-ink">
          <bdi>{admin.name}</bdi>
          {admin.isYou && <Badge tone="brand">أنت</Badge>}
          {admin.isPrimary && <Badge tone="neutral">المدير الأساسي</Badge>}
        </div>
        <bdi dir="ltr" className="text-caption text-ink-muted">{formatInternationalPhone(admin.phoneE164)}</bdi>
      </div>
      {!admin.isYou && !admin.isPrimary && <RemoveButtons admin={admin} isBusy={isBusy} onRemove={onRemove} />}
    </li>
  );
}

function AddAdminForm({ isBusy, error, onAdd, onCancel }: {
  isBusy: boolean;
  error: string | undefined;
  onAdd: (admin: { name: string; phone: string }) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onAdd({ name, phone });
  }
  return (
    <form onSubmit={handleSubmit} className="space-y-4 border-t border-line pt-4">
      <p className="text-caption text-ink-muted">المدير يرى الطلبات والمدفوعات وأرقام الأعضاء، ويضيف مديرين ويزيلهم. أضف من تثق به فقط.</p>
      <Field label="الاسم">
        {(control) => <Input {...control} autoComplete="off" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label="رقم الهاتف">
        {(control) => (
          <Input {...control} type="tel" dir="ltr" autoComplete="off" placeholder="059 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
        )}
      </Field>
      <ErrorBanner message={error} />
      <div className="grid gap-2 sm:flex">
        <Button type="submit" disabled={isBusy || !name.trim() || !phone.trim()} fullWidthOnMobile>{isBusy ? 'جارٍ الإضافة…' : 'إضافة'}</Button>
        <Button variant="secondary" disabled={isBusy} onClick={onCancel} fullWidthOnMobile>إلغاء</Button>
      </div>
    </form>
  );
}

/** Who runs the marketplace. An admin adds another by phone number and can remove them again. Admin only. */
export function AdminsCard({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const [isAdding, setIsAdding] = useState(false);
  const queryKey = [...queryKeys.adminAdmins(), userId];
  const { data, error } = useQuery({ queryKey, queryFn: fetchAdmins });
  const showNewList = (admins: AdminsResponse) => qc.setQueryData(queryKey, admins);
  const add = useMutation({
    mutationFn: addAdmin,
    onSuccess: (admins) => {
      showNewList(admins);
      setIsAdding(false);
    },
  });
  const remove = useMutation({ mutationFn: removeAdmin, onMutate: () => add.reset(), onSuccess: showNewList });

  return (
    <Card id="admins" aria-labelledby="admins-title" className="scroll-mt-28 space-y-4">
      <h2 id="admins-title" className="text-heading font-semibold text-ink">المديرون</h2>
      <ul className="list-none divide-y divide-line p-0">
        {data?.items.map((admin) => (
          <AdminRow key={admin.id} admin={admin} isBusy={remove.isPending} onRemove={() => remove.mutate(admin.id)} />
        ))}
      </ul>
      <ErrorBanner message={error?.message ?? remove.error?.message} />
      {add.isSuccess && !isAdding && (
        <NoticeBanner>أضفنا <bdi>{add.variables.name.trim()}</bdi>. ليدخل، يفتح صفحة الدخول ويكتب رقمه، ثم تؤكّد رقمه من هذه اللوحة.</NoticeBanner>
      )}
      {isAdding ? (
        <AddAdminForm isBusy={add.isPending} error={add.error?.message} onAdd={(admin) => add.mutate(admin)} onCancel={() => setIsAdding(false)} />
      ) : (
        <Button variant="secondary" onClick={() => { add.reset(); setIsAdding(true); }} fullWidthOnMobile>إضافة مدير</Button>
      )}
    </Card>
  );
}
