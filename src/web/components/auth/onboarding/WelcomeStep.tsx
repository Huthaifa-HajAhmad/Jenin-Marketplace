import { useNavigate } from 'react-router-dom';
import { SealHero } from '@web/components/auth/onboarding/hero-glyphs';
import { BIG_BUTTON, OnboardingFrame, useFocusOnMount } from '@web/components/auth/onboarding/OnboardingFrame';
import { Button } from '@web/components/ui';
import type { AuthUser } from '@web/lib/api';
import { cn } from '@web/lib/cn';
import { readReturnPath } from '@web/lib/return-path';

/** The closing moment for a new account, then back to the page the visitor came from. */
export function WelcomeStep({ user }: { user: AuthUser }) {
  const navigate = useNavigate();
  const heading = useFocusOnMount<HTMLHeadingElement>();
  return (
    <OnboardingFrame
      full
      stepKey="welcome"
      hero={
        <>
          <SealHero />
          <h1 ref={heading} tabIndex={-1} className="mt-2 text-display font-bold text-white outline-none">أهلاً {user.aliasName}</h1>
          <p className="text-subhead text-white/85">حسابك جاهز</p>
        </>
      }
    >
      <Button onClick={() => navigate(readReturnPath())} className={cn(BIG_BUTTON, 'bg-white text-ink hover:bg-white/90')}>
        متابعة التسوق
      </Button>
    </OnboardingFrame>
  );
}
