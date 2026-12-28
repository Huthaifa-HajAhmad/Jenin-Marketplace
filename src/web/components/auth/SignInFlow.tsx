import { useState } from 'react';
import { CodeConfirm, WhatsappConfirm } from '@web/components/auth/onboarding/ConfirmStep';
import { BrandHero, MessageHero } from '@web/components/auth/onboarding/hero-glyphs';
import { MarketIntro } from '@web/components/auth/onboarding/MarketIntro';
import { OnboardingFrame } from '@web/components/auth/onboarding/OnboardingFrame';
import { KeyHero, PasswordStep } from '@web/components/auth/onboarding/PasswordStep';
import { PhoneStep } from '@web/components/auth/onboarding/PhoneStep';
import { StoryFlow } from '@web/components/auth/story/StoryFlow';
import { hasSeenStory, markStorySeen } from '@web/components/auth/story/story-seen';
import { useSignIn } from '@web/components/auth/use-sign-in';
import { APP_SHORT_NAME_AR } from '@web/lib/navigation';

/** Sign-in, one question per screen: the phone number, then an admin's password, WhatsApp or a one-time code. */
export function SignInFlow() {
  const s = useSignIn();
  const { otp } = s;
  const [view, setView] = useState<'intro' | 'story' | 'phone'>(() => otp || hasSeenStory() ? 'phone' : 'intro');
  const openStory = () => setView('story');
  const continueByPhone = () => {
    markStorySeen();
    setView('phone');
    document.getElementById('page-content')?.focus({ preventScroll: true });
  };
  if (!otp && view === 'story') return <StoryFlow onDone={continueByPhone} />;
  if (!otp && view === 'intro') return <MarketIntro onPhone={continueByPhone} onStory={openStory} />;
  if (!otp) {
    return (
      <OnboardingFrame hero={<BrandHero />} step={1} stepKey="phone">
        <PhoneStep s={s} onOpenStory={openStory} />
      </OnboardingFrame>
    );
  }
  if (otp.passwordRequired) {
    return (
      <OnboardingFrame hero={<KeyHero />} step={2} stepKey="password">
        <PasswordStep s={s} />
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
