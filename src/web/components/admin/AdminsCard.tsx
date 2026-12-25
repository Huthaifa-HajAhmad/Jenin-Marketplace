import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminMember, AdminsResponse } from '@shared/contracts/admins';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { Badge, Button, Card, Field, Input } from '@web/components/ui';
import { addAdmin, fetchAdmins, removeAdmin, resetAdminPassword } from '@web/lib/admins-api';
import { formatInternationalPhone } from '@web/lib/formatters';
import { queryKeys } from '@web/lib/query-keys';

type RowAction = 'remove' | 'reset';

const ACTIONS = {
  remove: { label: 'إزالة', name: (admin: string) => `إزالة ${admin} من الإدارة`, confirm: 'تأكيد الإزالة', note: 'يعود عضواً عادياً فوراً.' },
  reset: {
    label: 'إعادة ضبط كلمة السر', name: (admin: string) => `إعادة ضبط كلمة سر ${admin}`, confirm: 'تأكيد إعادة الضبط',
    note: 'يخرج من كل أجهزته. ليدخل من جديد يكتب رقمه، ثم تؤكّده من هذه اللوحة، ويختار كلمة سر جديدة.',
  },
};

/** Both actions take a second, confirming tap. */
function AdminActions({ admin, isBusy, onAct }: { admin: AdminMember; isBusy: boolean; onAct: (action: RowAction) => void }) {
  const [chosen, setChosen] = useState<RowAction>();
  if (chosen) {
    const { name, confirm, note } = ACTIONS[chosen];
    return (
      <div className="w-full space-y-2" role="group" aria-label={name(admin.name)}>
        <p className="text-caption text-ink-muted">{note}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" disabled={isBusy} onClick={() => setChosen(undefined)}>إلغاء</Button>
          <Button variant="danger" size="sm" disabled={isBusy} onClick={() => { onAct(chosen); setChosen(undefined); }}>{confirm}</Button>
        </div>
      </div>
    );
  }
  const offered: RowAction[] = [...(admin.hasPassword ? ['reset' as const] : []), ...(admin.isPrimary ? [] : ['remove' as const])];
  return (
    <div className="flex flex-wrap gap-2">
      {offered.map((action) => (
        <Button key={action} variant="secondary" size="sm" aria-label={ACTIONS[action].name(admin.name)} disabled={isBusy} onClick={() => setChosen(action)}>
          {ACTIONS[action].label}
        </Button>
      ))}
    </div>
  );
}

function AdminRow({ admin, isBusy, onAct }: { admin: AdminMember; isBusy: boolean; onAct: (action: RowAction) => void }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-2 text-subhead font-semibold text-ink">
          <bdi>{admin.name}</bdi>
          {admin.isYou && <Badge tone="brand">أنت</Badge>}
          {admin.isPrimary && <Badge tone="neutral">المدير الأساسي</Badge>}
          {!admin.hasPassword && <Badge tone="neutral">بلا كلمة سر بعد</Badge>}
        </div>
        <bdi dir="ltr" className="text-caption text-ink-muted">{formatInternationalPhone(admin.phoneE164)}</bdi>
      </div>
      {!admin.isYou && <AdminActions admin={admin} isBusy={isBusy} onAct={onAct} />}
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
  const change = useMutation({
    mutationFn: ({ id, action }: { id: string; action: RowAction }) => (action === 'remove' ? removeAdmin(id) : resetAdminPassword(id)),
    onMutate: () => add.reset(),
    onSuccess: showNewList,
  });

  return (
    <Card id="admins" aria-labelledby="admins-title" className="scroll-mt-28 space-y-4">
      <h2 id="admins-title" className="text-heading font-semibold text-ink">المديرون</h2>
      <ul className="list-none divide-y divide-line p-0">
        {data?.items.map((admin) => (
          <AdminRow key={admin.id} admin={admin} isBusy={change.isPending} onAct={(action) => change.mutate({ id: admin.id, action })} />
        ))}
      </ul>
      <ErrorBanner message={error?.message ?? change.error?.message} />
      {add.isSuccess && !isAdding && (
        <NoticeBanner>أضفنا <bdi>{add.variables.name.trim()}</bdi>. ليدخل، يفتح صفحة الدخول ويكتب رقمه، ثم تؤكّد رقمه من هذه اللوحة، ويختار كلمة سره.</NoticeBanner>
      )}
      {isAdding ? (
        <AddAdminForm isBusy={add.isPending} error={add.error?.message} onAdd={(admin) => add.mutate(admin)} onCancel={() => setIsAdding(false)} />
      ) : (
        <Button variant="secondary" onClick={() => { add.reset(); setIsAdding(true); }} fullWidthOnMobile>إضافة مدير</Button>
      )}
    </Card>
  );
}
