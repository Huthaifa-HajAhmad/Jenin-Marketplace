import { readInviteToken } from '@web/lib/http';
import { GoogleAccess } from '@web/components/auth/GoogleAccess';
import { BrandHero } from '@web/components/auth/onboarding/hero-glyphs';
import {
  BIG_BUTTON, COLUMN_CLASS, PANEL_CLASS, SCREEN_CLASS, SHEET_CLASS, StepActions, StepHeading,
} from '@web/components/auth/onboarding/OnboardingFrame';
import { TatreezField } from '@web/components/auth/onboarding/tatreez';
import { Button } from '@web/components/ui';
import { cn } from '@web/lib/cn';

export function MarketIntro({ onPhone, onStory }: { onPhone: () => void; onStory: () => void }) {
  return (
    <div className={SCREEN_CLASS}>
      <header data-on-brand className={cn(PANEL_CLASS, 'flex min-h-52 flex-1 flex-col items-center justify-center gap-4 bg-brand px-6 pb-10 pt-[calc(1.5rem+env(safe-area-inset-top))] text-center')}>
        <TatreezField className="absolute inset-0 -z-10 text-white/[0.08]" />
        <BrandHero />
      </header>
      <section className={cn(SHEET_CLASS, 'pt-8')}>
        <div className={COLUMN_CLASS}>
          <StepHeading title="بِع، اشترِ، وتبرّع">
            اعرض ملابس لم تعد تلبسها، اكتشف عروض المحلات، أو تبرّع بقطعة لمن يحتاجها.
          </StepHeading>
          <p className="mt-4 text-subhead text-ink">
            {readInviteToken()
              ? 'وصلنا رابط الدعوة. سجّل برقم هاتفك لتأكيد حسابك.'
              : 'أول مرة؟ افتح رابط الدعوة للتسجيل. إذا كان لديك حساب، ادخل مباشرة.'}
          </p>
          <StepActions>
            <GoogleAccess />
            <Button className={BIG_BUTTON} onClick={onPhone}>المتابعة برقم الهاتف</Button>
            <Button className="w-full" variant="ghost" onClick={onStory}>كيف يعمل السوق؟</Button>
          </StepActions>
        </div>
      </section>
    </div>
  );
}
