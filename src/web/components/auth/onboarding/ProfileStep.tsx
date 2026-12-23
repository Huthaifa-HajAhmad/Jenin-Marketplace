import { ErrorBanner } from '@web/components/admin/Banners';
import { AvatarHero } from '@web/components/auth/onboarding/hero-glyphs';
import { BIG_BUTTON, OnboardingFrame, StepActions, StepHeading } from '@web/components/auth/onboarding/OnboardingFrame';
import { OTHER_TOWN, TOWNS, useProfileStep } from '@web/components/auth/onboarding/use-profile-step';
import { Button, Field, Input } from '@web/components/ui';
import type { AuthUser } from '@web/lib/api';
import { cn } from '@web/lib/cn';

type ProfileState = ReturnType<typeof useProfileStep>;

const CHIP =
  'flex h-10 cursor-pointer items-center rounded-full bg-surface px-4 text-subhead text-ink ring-1 ring-inset ring-line-strong transition-colors duration-150 ' +
  'has-[:checked]:bg-ink has-[:checked]:text-canvas has-[:checked]:ring-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink';

/** Towns as tappable chips; "other" opens a field for any town not in the list. */
function TownPicker({ p }: { p: ProfileState }) {
  return (
    <fieldset className="m-0 mt-5 border-0 p-0">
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
        <Field label="اسم البلدة" className="mt-3">
          {(control) => <Input {...control} value={p.otherTown} onChange={(e) => p.setOtherTown(e.target.value)} />}
        </Field>
      )}
    </fieldset>
  );
}

/** Step 3, for new accounts only, after sign-in: the public name, the town and the 18+ confirmation. */
export function ProfileStep({ user }: { user: AuthUser }) {
  const p = useProfileStep(user);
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
        <label className="mt-5 flex min-h-11 cursor-pointer items-center gap-3 text-subhead text-ink">
          <input type="checkbox" checked={p.isAdult} onChange={(e) => p.setIsAdult(e.target.checked)} className="size-5 shrink-0 accent-ink" />
          عمري 18 عاماً أو أكثر
        </label>
        <ErrorBanner className="mt-3" message={p.save.error?.message} />
        <StepActions>
          <Button type="submit" disabled={!p.canSave} className={cn(BIG_BUTTON)}>
            {p.save.isPending ? 'جارٍ الحفظ…' : 'ابدأ التسوق'}
          </Button>
        </StepActions>
      </form>
    </OnboardingFrame>
  );
}
