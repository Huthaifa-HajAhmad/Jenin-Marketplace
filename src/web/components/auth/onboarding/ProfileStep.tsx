import { Check } from 'lucide-react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { AvatarHero } from '@web/components/auth/onboarding/hero-glyphs';
import { BIG_BUTTON, OnboardingFrame, StepActions, StepHeading } from '@web/components/auth/onboarding/OnboardingFrame';
import { OTHER_TOWN, TOWNS, useProfileStep } from '@web/components/auth/onboarding/use-profile-step';
import { useEndSession } from '@web/components/auth/use-end-session';
import { Button, Field, Input } from '@web/components/ui';
import type { AuthUser } from '@web/lib/api';
import { cn } from '@web/lib/cn';

type ProfileState = ReturnType<typeof useProfileStep>;

const CHIP =
  'flex h-10 cursor-pointer items-center rounded-full bg-surface px-4 text-subhead text-ink ring-1 ring-inset ring-line-strong transition-[background-color,color,box-shadow,transform] duration-150 ease-out-strong motion-safe:active:scale-[0.96] ' +
  'has-[:checked]:bg-ink has-[:checked]:text-canvas has-[:checked]:ring-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink';

/** Towns as tappable chips; "other" opens a field for any town not in the list. */
function TownPicker({ p }: { p: ProfileState }) {
  return (
    <fieldset className="mt-5 border-0 p-0">
      <legend className="mb-2 p-0 text-subhead font-medium text-ink">البلدة</legend>
      <div className="flex flex-wrap gap-2">
        {[...TOWNS, OTHER_TOWN].map((town) => (
          <label key={town} className={CHIP}>
            <input type="radio" name="town" value={town} checked={p.town === town} onChange={() => p.setTown(town)} className="sr-only" />
            {town}
          </label>
        ))}
      </div>
      {p.town === OTHER_TOWN && (
        <Field
          label="اسم البلدة"
          error={p.otherTown.trim() === OTHER_TOWN ? 'اكتب اسم بلدتك الفعلي.' : undefined}
          className="mt-3 animate-reveal"
        >
          {(control) => <Input {...control} value={p.otherTown} onChange={(e) => p.setOtherTown(e.target.value)} />}
        </Field>
      )}
    </fieldset>
  );
}

/** The 18+ confirmation. The box is still a real checkbox; only its look and the tick are ours. */
function AdultCheck({ p }: { p: ProfileState }) {
  return (
    <label className="mt-6 flex min-h-13 cursor-pointer items-center gap-3 rounded-tile bg-surface px-3.5 text-subhead text-ink ring-1 ring-inset ring-line-strong transition-[box-shadow] duration-150 has-[:checked]:ring-ink">
      <span className="relative grid size-6 shrink-0 place-items-center">
        <input
          type="checkbox"
          checked={p.isAdult}
          onChange={(e) => p.setIsAdult(e.target.checked)}
          className="peer absolute inset-0 size-6 cursor-pointer appearance-none rounded-[7px] bg-surface ring-1 ring-inset ring-line-strong transition-[background-color,box-shadow] duration-150 checked:bg-ink checked:ring-ink forced-colors:appearance-auto"
        />
        <Check
          aria-hidden="true"
          strokeWidth={3}
          className="pointer-events-none relative size-4 scale-50 text-canvas opacity-0 transition-[opacity,transform] duration-150 ease-out-strong peer-checked:scale-100 peer-checked:opacity-100 forced-colors:hidden"
        />
      </span>
      عمري 18 عاماً أو أكثر
    </label>
  );
}

/** Step 3, for new accounts only, after sign-in: the public name, the town and the 18+ confirmation. */
export function ProfileStep({ user }: { user: AuthUser }) {
  const p = useProfileStep(user);
  const end = useEndSession();
  return (
    <OnboardingFrame hero={<AvatarHero name={p.aliasName} area={p.area} />} step={3} stepKey="profile" closable={false}>
      <form
        className="flex flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (p.canSave) p.save.mutate();
        }}
      >
        <StepHeading title="عرّفنا بك" />
        <Field label="الاسم الظاهر للمشترين" className="mt-5">
          {(control) => (
            <Input {...control} autoComplete="nickname" placeholder="أم محمد" value={p.aliasName} onChange={(e) => p.setAliasName(e.target.value)} className="h-12" />
          )}
        </Field>
        <TownPicker p={p} />
        <AdultCheck p={p} />
        <ErrorBanner className="mt-3" message={p.save.error?.message ?? end.error?.message} />
        <StepActions>
          <Button type="submit" disabled={!p.canSave} className={cn(BIG_BUTTON)}>
            {p.save.isPending ? 'جارٍ الحفظ…' : 'ابدأ التسوق'}
          </Button>
          <Button variant="ghost" disabled={end.isPending} onClick={() => end.mutate(false)} className="w-full">
            تسجيل الخروج
          </Button>
        </StepActions>
      </form>
    </OnboardingFrame>
  );
}
