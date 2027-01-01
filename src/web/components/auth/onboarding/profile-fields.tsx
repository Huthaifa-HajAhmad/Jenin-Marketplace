import { Check } from 'lucide-react';
import { OTHER_TOWN, TOWNS } from '@web/components/auth/towns';
import { Field, Input } from '@web/components/ui';

const CHIP =
  'flex h-10 cursor-pointer items-center rounded-full bg-surface px-4 text-subhead text-ink ring-1 ring-inset ring-line-strong transition-[background-color,color,box-shadow,transform] duration-150 ease-out-strong motion-safe:active:scale-[0.96] ' +
  'has-[:checked]:bg-brand has-[:checked]:text-canvas has-[:checked]:ring-brand has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand';

/** Opens in a new tab, so typed onboarding details are not lost. */
export function LegalLink({ to, children }: { to: string; children: string }) {
  return <a href={to} target="_blank" rel="noreferrer" className="font-semibold text-ink underline">{children}</a>;
}

/** Shows that the phone number is complete. */
export function CompleteMark() {
  return (
    <span
      aria-hidden="true"
      data-slot="number-complete"
      className="pointer-events-none absolute inset-y-0 right-3.5 my-auto grid size-7 place-items-center rounded-full bg-brand text-white motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-75 motion-safe:duration-200 motion-safe:ease-out-strong"
    >
      <Check className="size-4" strokeWidth={3} />
    </span>
  );
}

/** Towns as tappable chips; "other" opens a field for any town not in the list. */
export function TownPicker({
  town,
  setTown,
  otherTown,
  setOtherTown,
  error,
}: {
  town: string;
  setTown: (value: string) => void;
  otherTown: string;
  setOtherTown: (value: string) => void;
  error?: string;
}) {
  return (
    <fieldset className="mt-5 border-0 p-0">
      <legend className="mb-2 p-0 text-subhead font-medium text-ink">البلدة</legend>
      <div className="flex flex-wrap gap-2">
        {[...TOWNS, OTHER_TOWN].map((item) => (
          <label key={item} className={CHIP}>
            <input type="radio" name="town" value={item} checked={town === item} aria-invalid={error ? true : undefined} onChange={() => setTown(item)} className="sr-only" />
            {item}
          </label>
        ))}
      </div>
      {town === OTHER_TOWN && (
        <Field
          label="اسم البلدة"
          error={otherTown.trim() === OTHER_TOWN ? 'اكتب اسم بلدتك الفعلي.' : error}
          className="mt-3 animate-reveal"
        >
          {(control) => <Input {...control} value={otherTown} onChange={(e) => setOtherTown(e.target.value)} />}
        </Field>
      )}
      {error && town !== OTHER_TOWN && (
        <p role="alert" className="mt-1.5 text-caption font-medium text-danger">{error}</p>
      )}
    </fieldset>
  );
}

/** The 18+ confirmation checkbox. */
export function AdultCheck({ checked, onChange, error }: { checked: boolean; onChange: (checked: boolean) => void; error?: string }) {
  return (
    <div className="mt-6 space-y-1.5">
      <label className="flex min-h-13 cursor-pointer items-center gap-3 rounded-tile bg-surface px-3.5 text-subhead text-ink ring-1 ring-inset ring-line-strong transition-[box-shadow] duration-150 has-[:checked]:ring-brand">
        <span className="relative grid size-6 shrink-0 place-items-center">
          <input
            type="checkbox"
            checked={checked}
            aria-invalid={error ? true : undefined}
            onChange={(e) => onChange(e.target.checked)}
            className="peer absolute inset-0 size-6 cursor-pointer appearance-none rounded-[7px] bg-surface ring-1 ring-inset ring-line-strong transition-[background-color,box-shadow] duration-150 checked:bg-brand checked:ring-brand forced-colors:appearance-auto"
          />
          <Check
            aria-hidden="true"
            strokeWidth={3}
            className="pointer-events-none relative size-4 scale-50 text-canvas opacity-0 transition-[opacity,transform] duration-150 ease-out-strong peer-checked:scale-100 peer-checked:opacity-100 forced-colors:hidden"
          />
        </span>
        عمري 18 عاماً أو أكثر
      </label>
      {error && <p role="alert" className="text-caption font-medium text-danger">{error}</p>}
    </div>
  );
}
