import { GoogleAccess } from '@web/components/auth/GoogleAccess';
import { BrandHero } from '@web/components/auth/onboarding/hero-glyphs';
import {
  BIG_BUTTON, COLUMN_CLASS, PANEL_CLASS, SCREEN_CLASS, SHEET_CLASS, StepHeading,
} from '@web/components/auth/onboarding/OnboardingFrame';
import { TatreezField } from '@web/components/auth/onboarding/tatreez';
import { Button } from '@web/components/ui';
import { cn } from '@web/lib/cn';
import { readInviteToken, type PendingGoogleState } from '@web/lib/http';

export function MarketIntro({
  onPhone,
  onStory,
  onPendingGoogle,
}: {
  onPhone: () => void;
  onStory: () => void;
  onPendingGoogle?: (pending: PendingGoogleState) => void;
}) {
  const hasInvite = Boolean(readInviteToken());
  return (
    <div className={SCREEN_CLASS}>
      <header
        data-on-brand
        className={cn(
          PANEL_CLASS,
          'flex min-h-[max(11.5rem,27dvh)] flex-col items-center justify-center gap-3 bg-brand px-6 pb-12 pt-[calc(1.75rem+env(safe-area-inset-top))] text-center',
        )}
      >
        <TatreezField className="absolute inset-0 -z-10 text-white/[0.08]" />
        <BrandHero />
      </header>
      <section className={cn(SHEET_CLASS, 'flex-1 pt-7')}>
        <div className={cn(COLUMN_CLASS, 'flex flex-1 flex-col wide:flex-none')}>
          <StepHeading title="بيع، اشتري، وتبرّع">
            اعرض ملابس لم تعد تلبسها، اكتشف عروض المحلات، أو تبرّع بقطعة لمن يحتاجها.
          </StepHeading>
          {hasInvite ? (
            <p className="mt-4 rounded-tile bg-brand-soft px-3.5 py-2.5 text-caption font-medium text-brand">
              وصلنا رابط الدعوة. سجّل برقم هاتفك لتأكيد حسابك.
            </p>
          ) : (
            <p className="mt-4 text-subhead text-ink-muted">
              أول مرة؟ افتح رابط الدعوة للتسجيل. إذا كان لديك حساب، ادخل مباشرة.
            </p>
          )}
          <div className="mt-6 space-y-3">
            <Button className={BIG_BUTTON} onClick={onPhone}>المتابعة برقم الهاتف</Button>
            <Button className="w-full" variant="ghost" onClick={onStory}>كيف يعمل السوق؟</Button>
          </div>
          <div className="mt-4">
            <GoogleAccess onPendingLink={onPendingGoogle} />
          </div>
        </div>
      </section>
    </div>
  );
}
