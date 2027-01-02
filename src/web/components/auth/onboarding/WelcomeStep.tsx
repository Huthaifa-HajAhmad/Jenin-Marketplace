import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { SealHero } from '@web/components/auth/onboarding/hero-glyphs';
import { clearWelcomePending } from '@web/components/auth/onboarding/is-onboarding';
import { BIG_BUTTON, OnboardingFrame, useFocusOnMount } from '@web/components/auth/onboarding/OnboardingFrame';
import { Button } from '@web/components/ui';
import type { AuthUser } from '@web/lib/api';
import { cn } from '@web/lib/cn';
import { routeTitle } from '@web/lib/navigation';
import { clearGoogleLinkOutcome, readGoogleLinkOutcome } from '@web/lib/http';
import { readReturnPath } from '@web/lib/return-path';

function welcomeTarget(destination: string) {
  const { pathname, searchParams } = new URL(destination, window.location.origin);
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { destination, label: 'متابعة التسوق' };
  if (path === '/sell') {
    return { destination, label: searchParams.get('type') === 'donation' ? 'أضف قطعة للتبرع' : 'أضف قطعة' };
  }
  const title = routeTitle(path);
  if (title === routeTitle('*')) return { destination: '/', label: 'متابعة التسوق' };
  return { destination, label: `الذهاب إلى ${title}` };
}

/** The closing moment for a new account, then back to the page the visitor came from. */
export function WelcomeStep({ user }: { user: AuthUser }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const [googleOutcome] = useState(() => readGoogleLinkOutcome());
  const hasWelcomeState = Boolean((state as { welcome?: boolean } | null)?.welcome);
  useEffect(() => {
    clearGoogleLinkOutcome();
  }, []);
  useEffect(() => {
    if (hasWelcomeState) clearWelcomePending();
  }, [hasWelcomeState]);
  const { destination, label } = welcomeTarget(user.role === 'admin' || user.role === 'staff' ? '/admin' : readReturnPath());
  const showLinked = user.role === 'user' && (googleOutcome === 'linked' || user.googleLinked);
  const showConflict = user.role === 'user' && googleOutcome === 'conflict';
  return (
    <OnboardingFrame
      full
      stepKey="welcome"
      hero={
        <>
          <SealHero />
          <h1 ref={heading} tabIndex={-1} className="mt-2 text-display font-bold text-white outline-none">أهلاً {user.aliasName}</h1>
          <p className="text-subhead text-white/85">حسابك جاهز</p>
          {showLinked && (
            <p className="text-caption text-white/85">تم ربط حساب Google للدخول السريع لاحقاً</p>
          )}
          {showConflict && (
            <p className="text-caption text-white/85">تم إنشاء حسابك، لكن تعذّر ربط Google لأن أحد الحسابين مرتبط بحساب آخر.</p>
          )}
        </>
      }
    >
      <Button
        onClick={() => {
          clearWelcomePending();
          navigate(destination);
        }}
        className={cn(BIG_BUTTON, 'bg-white text-ink hover:bg-white/90')}
      >
        {label}
      </Button>
    </OnboardingFrame>
  );
}
