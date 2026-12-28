import { useEffect, useState } from 'react';
import { GoogleAccess } from '@web/components/auth/GoogleAccess';
import { BrandHero } from '@web/components/auth/onboarding/hero-glyphs';
import {
  BIG_BUTTON, COLUMN_CLASS, CloseLink, PANEL_CLASS, SCREEN_CLASS, SHEET_CLASS, StepHeading,
} from '@web/components/auth/onboarding/OnboardingFrame';
import { LegalLink } from '@web/components/auth/onboarding/profile-fields';
import { TatreezField } from '@web/components/auth/onboarding/tatreez';
import { Button } from '@web/components/ui';
import { Skeleton } from '@web/components/ui/shadcn/skeleton';
import { cn } from '@web/lib/cn';
import { clearInviteToken, hasGoogleAuthHint, readInviteToken, type PendingGoogleState } from '@web/lib/http';
import { useMe } from '@web/lib/use-shell';

export function MarketIntro({
  onPhone,
  onStory,
  onPendingGoogle,
  closable = false,
}: {
  onPhone: () => void;
  onStory: () => void;
  onPendingGoogle?: (pending: PendingGoogleState) => void;
  closable?: boolean;
}) {
  const { data: meData } = useMe();
  const hasGoogle = Boolean(meData?.googleClientId);
  const expectGoogle = meData === undefined ? hasGoogleAuthHint() : hasGoogle;
  const badInvite = meData?.inviteStatus === 'invalid' || meData?.inviteStatus === 'expired';
  const [rejectedInvite, setRejectedInvite] = useState(false);
  useEffect(() => {
    if (badInvite) {
      clearInviteToken();
      setRejectedInvite(true);
    }
  }, [badInvite]);
  const hasInvite = !rejectedInvite && !badInvite && Boolean(readInviteToken());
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
        {closable && <CloseLink />}
        <BrandHero />
      </header>
      <section className={cn(SHEET_CLASS, 'flex-1 pt-7')}>
        <div className={cn(COLUMN_CLASS, 'flex flex-1 flex-col wide:flex-none')}>
          <StepHeading title="بيع، اشتري، وتبرّع">
            اعرض ملابس لم تعد تلبسها، اكتشف عروض المحلات، أو تبرّع بقطعة لمن يحتاجها.
          </StepHeading>
          {rejectedInvite || badInvite ? (
            <p role="alert" className="mt-4 rounded-tile bg-danger-soft px-3.5 py-2.5 text-caption font-medium text-danger">
              رابط الدعوة هذا مستخدم أو منتهي الصلاحية. اطلب رابطاً جديداً أو سجّل الدخول إذا كان لديك حساب.
            </p>
          ) : hasInvite ? (
            <p className="mt-4 rounded-tile bg-brand-soft px-3.5 py-2.5 text-caption font-medium text-brand">
              {meData === undefined
                ? 'وصلنا رابط الدعوة. أكمل التسجيل للبدء مباشرة.'
                : hasGoogle
                  ? 'وصلنا رابط الدعوة. سجّل بحساب Google للبدء مباشرة.'
                  : 'وصلنا رابط الدعوة. سجّل برقم هاتفك لتأكيد حسابك.'}
            </p>
          ) : meData?.inviteOnly ? (
            <p className="mt-4 text-subhead text-ink-muted">
              أول مرة؟ افتح رابط الدعوة للتسجيل. إذا كان لديك حساب، ادخل مباشرة.
            </p>
          ) : meData !== undefined ? (
            <p className="mt-4 text-subhead text-ink-muted">
              سجّل بحساب Google أو برقم هاتفك للبدء.
            </p>
          ) : null}
          {meData === undefined ? (
            <div aria-hidden="true" className={cn('mt-6 space-y-3', expectGoogle ? 'min-h-[18.5rem]' : 'min-h-[7.5rem]')}>
              <Skeleton className={cn('w-full rounded-tile', expectGoogle ? 'h-24' : 'h-14')} />
              <Skeleton className="h-11 w-full rounded-full" />
              {expectGoogle && (
                <>
                  <Skeleton className="h-4 w-full rounded-full" />
                  <Skeleton className="h-12 w-full rounded-full" />
                  <Skeleton className="mx-auto h-4 w-3/4 rounded-full" />
                </>
              )}
            </div>
          ) : hasGoogle ? (
            <div className="mt-6 space-y-3">
              <GoogleAccess variant="primary" onPendingLink={onPendingGoogle} />
              <Button className="w-full" variant="ghost" onClick={onStory}>كيف يعمل السوق؟</Button>
              <div className="flex items-center gap-3 pt-1" aria-hidden="true">
                <span className="h-px flex-1 bg-line" />
                <span className="text-caption text-ink-muted">أو</span>
                <span className="h-px flex-1 bg-line" />
              </div>
              <Button
                className="h-12 w-full text-subhead font-semibold"
                variant="secondary"
                onClick={onPhone}
              >
                المتابعة برقم الهاتف
              </Button>
              <p className="text-center text-caption text-ink-muted">
                ليس لديك حساب Google؟ أكّد رقمك عبر واتساب أو ادخل بحساب الإدارة.
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-3">
              <Button className={BIG_BUTTON} onClick={onPhone}>المتابعة برقم الهاتف</Button>
              <Button className="w-full" variant="ghost" onClick={onStory}>كيف يعمل السوق؟</Button>
            </div>
          )}
          <p className="mt-auto pt-6 text-center text-caption text-ink-muted">
            بالمتابعة توافق على <LegalLink to="/terms">شروط الاستخدام</LegalLink> و<LegalLink to="/privacy">سياسة الخصوصية</LegalLink>
            {' · '}
            <LegalLink to="/help">المساعدة</LegalLink>
          </p>
        </div>
      </section>
    </div>
  );
}
