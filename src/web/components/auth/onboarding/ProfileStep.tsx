import { ErrorBanner } from '@web/components/admin/Banners';
import { AvatarHero } from '@web/components/auth/onboarding/hero-glyphs';
import { BIG_BUTTON, OnboardingFrame, StepActions, StepHeading } from '@web/components/auth/onboarding/OnboardingFrame';
import { PendingGoogleConfirmCard } from '@web/components/auth/onboarding/PendingGoogleConfirmCard';
import { AdultCheck, TownPicker } from '@web/components/auth/onboarding/profile-fields';
import { useProfileStep } from '@web/components/auth/onboarding/use-profile-step';
import { useEndSession } from '@web/components/auth/use-end-session';
import { Button, Field, Input } from '@web/components/ui';
import type { AuthUser } from '@web/lib/api';
import { cn } from '@web/lib/cn';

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
        {p.pendingGoogle?.confirmationId && (
          <PendingGoogleConfirmCard
            pendingGoogle={p.pendingGoogle}
            checked={p.confirmGoogleLink}
            onChange={p.setConfirmGoogleLink}
            onCancel={p.cancelPendingGoogle}
            checkboxLabel={user.role !== 'user' ? 'ربط حساب Google هذا بحساب الإدارة' : 'ربط حساب Google هذا بحسابي'}
          />
        )}
        <Field label="الاسم الظاهر للمشترين" className="mt-5">
          {(control) => (
            <Input {...control} autoComplete="nickname" placeholder="أم محمد" value={p.aliasName} onChange={(e) => p.setAliasName(e.target.value)} className="h-12" />
          )}
        </Field>
        <TownPicker town={p.town} setTown={p.setTown} otherTown={p.otherTown} setOtherTown={p.setOtherTown} />
        <AdultCheck checked={p.isAdult} onChange={p.setIsAdult} />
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
