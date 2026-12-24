import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { CodeConfirm, WhatsappConfirm } from '@web/components/auth/onboarding/ConfirmStep';
import { BrandHero, MessageHero } from '@web/components/auth/onboarding/hero-glyphs';
import { OnboardingFrame } from '@web/components/auth/onboarding/OnboardingFrame';
import { PhoneStep } from '@web/components/auth/onboarding/PhoneStep';
import { hasSetupHash } from '@web/components/auth/setup-hash';
import { StoryFlow } from '@web/components/auth/story/StoryFlow';
import { hasSeenStory, markStorySeen } from '@web/components/auth/story/story-seen';
import { useSignIn } from '@web/components/auth/use-sign-in';
import { APP_SHORT_NAME_AR } from '@web/lib/navigation';

/** Opens the story by itself on a first visit, but not on the set-up address or over a sign-in that has already started. */
function useStory(hasStarted: boolean) {
  const { hash } = useLocation();
  const [isNew] = useState(() => !hasSeenStory() && !hasStarted);
  // Unknown until the visitor opens or leaves the story themselves.
  const [choice, setChoice] = useState<boolean>();
  return {
    isOpen: choice ?? (isNew && !hasSetupHash(hash)),
    open: () => setChoice(true),
    finish: () => {
      markStorySeen();
      setChoice(false);
      // The button that was pressed is gone, so keyboard and screen reader users start at the new step.
      document.getElementById('page-content')?.focus({ preventScroll: true });
    },
  };
}

/** Sign-in, one question per screen: the phone number, then WhatsApp or a one-time code. */
export function SignInFlow() {
  const s = useSignIn();
  const { otp } = s;
  const story = useStory(Boolean(otp));
  if (!otp && story.isOpen) return <StoryFlow onDone={story.finish} />;
  if (!otp) {
    return (
      <OnboardingFrame hero={<BrandHero />} step={1} stepKey="phone">
        <PhoneStep s={s} onOpenStory={story.open} />
      </OnboardingFrame>
    );
  }
  return (
    <OnboardingFrame
      hero={<MessageHero text={s.waitsForStaff ? `طلب دخول إلى ${APP_SHORT_NAME_AR}` : 'رمز التحقق'} />}
      step={2}
      stepKey={s.waitsForStaff ? 'whatsapp' : 'code'}
    >
      {s.waitsForStaff ? <WhatsappConfirm s={s} otp={otp} /> : <CodeConfirm s={s} otp={otp} />}
    </OnboardingFrame>
  );
}
