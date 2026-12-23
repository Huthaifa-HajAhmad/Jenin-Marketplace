import { useState, type FormEvent } from 'react';
import { parseShekelsToAgorot } from '@shared/arabic/normalize';
import { Button, Field, Input } from '@web/components/ui';

/** A price offer in shekels. Empty, zero or unreadable amounts get an inline error instead of silence. */
export function OfferForm({ onSubmit, isPending }: { onSubmit: (agorot: number, reset: () => void) => void; isPending: boolean }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const agorot = parseShekelsToAgorot(value);
    if (agorot === null || agorot <= 0) {
      setError('أدخل مبلغاً أكبر من صفر.');
      return;
    }
    setError(null);
    onSubmit(agorot, () => setValue(''));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <Field label="قيمة عرضك بالشيكل" hint="يبقى العرض صالحاً 24 ساعة." error={error} className="flex-1">
        {(control) => (
          <Input
            {...control}
            inputMode="decimal"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
            placeholder="مثال: 80"
          />
        )}
      </Field>
      <Button type="submit" variant="secondary" disabled={isPending} className="sm:mt-8">
        تقديم عرض
      </Button>
    </form>
  );
}
