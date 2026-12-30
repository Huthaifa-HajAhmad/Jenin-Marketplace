import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Store } from 'lucide-react';
import { Notice, errorText } from '@web/components/listings/Notice';
import { Button, Card, Field, Input, Textarea } from '@web/components/ui';
import { submitMerchantApplication, type AuthUser } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

function SubmitRow({ canSubmit }: { canSubmit: boolean }) {
  return (
    <div className="space-y-1.5 sm:col-span-2">
      <Button type="submit" fullWidthOnMobile disabled={!canSubmit}>
        طلب توثيق المحل
      </Button>
      {!canSubmit && (
        <p className="text-caption text-ink-muted">أكمل اسم المحل والمنطقة وإثبات النشاط.</p>
      )}
    </div>
  );
}

function CardHeading() {
  return (
    <h2 id="merchant-application-title" className="flex items-center gap-2 text-heading font-bold text-ink">
      <Store className="size-5 shrink-0 text-accent" aria-hidden="true" />
      هل تملك محلاً تجارياً؟
    </h2>
  );
}

function MerchantApplicationForm({
  formId,
  defaultArea,
  onSubmitted,
}: {
  formId: string;
  defaultArea: string;
  onSubmitted: () => void;
}) {
  const client = useQueryClient();
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const [shopName, setShopName] = useState('');
  const [area, setArea] = useState(defaultArea || 'جنين');
  const [proofNote, setProofNote] = useState('');

  useEffect(() => {
    firstFieldRef.current?.focus();
  }, []);

  const apply = useMutation({
    mutationFn: () => submitMerchantApplication({ shopName, area, proofNote }),
    onSuccess: () => {
      setShopName('');
      setProofNote('');
      onSubmitted();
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
    <form id={formId} onSubmit={submit} className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
      <Field label="اسم المحل بالمنصة">
        {(control) => <Input {...control} ref={firstFieldRef} value={shopName} onChange={(e) => setShopName(e.target.value)} />}
      </Field>
      <Field label="عنوان / منطقة المحل">
        {(control) => <Input {...control} value={area} onChange={(e) => setArea(e.target.value)} />}
      </Field>
      <Field label="وصف المحل أو إثبات النشاط" className="sm:col-span-2">
        {(control) => <Textarea {...control} rows={3} value={proofNote} onChange={(e) => setProofNote(e.target.value)} />}
      </Field>
      {error && <div className="sm:col-span-2"><Notice tone="error">{error}</Notice></div>}
      <SubmitRow canSubmit={canSubmit} />
    </form>
  );
}

/** Lets a regular seller ask the team to verify their shop. Collapsed until opened. */
export function MerchantApplicationCard({ user, defaultOpen = false }: { user: AuthUser; defaultOpen?: boolean }) {
  const formId = useId();
  const [open, setOpen] = useState(defaultOpen);
  const isRejected = user.merchantApplicationStatus === 'rejected';

  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);

  if (user.merchantApplicationStatus === 'pending') {
    return (
      <Card aria-labelledby="merchant-application-title" className="space-y-4">
        <CardHeading />
        <p className="text-body text-brand">طلب توثيق محلك ({user.shopName}) قيد المراجعة.</p>
      </Card>
    );
  }

  const isIdle = !isRejected && !open;

  return (
    <Card
      tier={isIdle ? 'sunken' : undefined}
      aria-labelledby="merchant-application-title"
      className={isIdle ? 'px-4 py-3 sm:px-5 sm:py-3.5' : 'space-y-4'}
    >
      <div className={isIdle ? 'flex flex-wrap items-center justify-between gap-2' : 'flex flex-wrap items-center justify-between gap-3'}>
        {isIdle ? (
          <h2 id="merchant-application-title" className="flex items-center gap-1.5 text-caption font-medium text-ink-muted">
            <Store className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
            هل تملك محلاً تجارياً؟
          </h2>
        ) : (
          <CardHeading />
        )}
        <Button
          type="button"
          variant={isIdle ? 'ghost' : open ? 'ghost' : 'secondary'}
          size={isIdle ? 'sm' : undefined}
          aria-expanded={open}
          aria-controls={formId}
          onClick={() => setOpen((prev) => !prev)}
          fullWidthOnMobile={!isIdle}
          className={isIdle ? 'px-2 text-caption font-semibold text-ink underline underline-offset-4 hover:bg-transparent' : undefined}
        >
          {open ? 'إخفاء النموذج' : isRejected ? 'إعادة تقديم طلب التوثيق' : 'تقديم طلب توثيق محل'}
        </Button>
      </div>
      {isRejected && (
        <Notice tone="error">
          تم رفض طلب توثيق محلك{user.shopName ? ` (${user.shopName})` : ''}.
          {user.merchantDecisionNote ? ` السبب: ${user.merchantDecisionNote}` : ' يمكنك تعديل التفاصيل وإعادة التقديم.'}
        </Notice>
      )}
      {open && (
        <MerchantApplicationForm
          formId={formId}
          defaultArea={user.area}
          onSubmitted={() => setOpen(false)}
        />
      )}
    </Card>
  );
}
