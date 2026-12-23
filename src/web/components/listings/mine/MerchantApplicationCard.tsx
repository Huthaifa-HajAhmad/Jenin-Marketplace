import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Store } from 'lucide-react';
import { Notice, errorText } from '@web/components/listings/Notice';
import { Button, Card, Field, Input } from '@web/components/ui';
import { submitMerchantApplication, type AuthUser } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

function SubmitRow({ canSubmit }: { canSubmit: boolean }) {
  return (
    <div className="space-y-1.5 sm:col-span-3">
      <Button type="submit" fullWidthOnMobile disabled={!canSubmit}>
        طلب توثيق المحل
      </Button>
      {!canSubmit && (
        <p className="m-0 text-caption text-ink-muted">أكمل اسم المحل والمنطقة وإثبات النشاط.</p>
      )}
    </div>
  );
}

/** Lets a regular seller ask the team to verify their shop. Every field has a visible label. */
export function MerchantApplicationCard({ user }: { user: AuthUser }) {
  const client = useQueryClient();
  const [shopName, setShopName] = useState('');
  const [area, setArea] = useState('جنين');
  const [proofNote, setProofNote] = useState('');
  const apply = useMutation({
    mutationFn: () => submitMerchantApplication({ shopName, area, proofNote }),
    onSuccess: () => {
      setShopName('');
      setProofNote('');
      return client.invalidateQueries({ queryKey: queryKeys.me() });
    },
  });
  const error = errorText(apply.error);
  const canSubmit = !apply.isPending && shopName.trim().length >= 2 && proofNote.trim().length >= 5;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canSubmit) apply.mutate();
  };

  return (
    <Card aria-labelledby="merchant-application-title" className="space-y-4">
      <h2 id="merchant-application-title" className="m-0 flex items-center gap-2 text-heading font-bold text-ink">
        <Store className="size-5 text-accent" aria-hidden="true" />
        هل تملك محلاً في جنين؟
      </h2>
      {user.merchantApplicationStatus === 'pending' ? (
        <p className="m-0 text-body text-brand">طلب توثيق محلك ({user.shopName}) قيد المراجعة.</p>
      ) : (
        <form onSubmit={submit} className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-3">
          <Field label="اسم المحل بالمنصة">
            {(control) => <Input {...control} value={shopName} onChange={(e) => setShopName(e.target.value)} />}
          </Field>
          <Field label="عنوان / منطقة المحل">
            {(control) => <Input {...control} value={area} onChange={(e) => setArea(e.target.value)} />}
          </Field>
          <Field label="وصف المحل أو إثبات النشاط">
            {(control) => <Input {...control} value={proofNote} onChange={(e) => setProofNote(e.target.value)} />}
          </Field>
          {error && <div className="sm:col-span-3"><Notice tone="error">{error}</Notice></div>}
          <SubmitRow canSubmit={canSubmit} />
        </form>
      )}
    </Card>
  );
}
