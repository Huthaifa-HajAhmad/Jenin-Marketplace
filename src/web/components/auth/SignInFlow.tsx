import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CodeConfirm, WhatsappConfirm } from '@web/components/auth/onboarding/ConfirmStep';
import { BrandHero, MessageHero } from '@web/components/auth/onboarding/hero-glyphs';
import { MarketIntro } from '@web/components/auth/onboarding/MarketIntro';
import { OnboardingFrame } from '@web/components/auth/onboarding/OnboardingFrame';
import { KeyHero, PasswordStep } from '@web/components/auth/onboarding/PasswordStep';
import { PhoneStep } from '@web/components/auth/onboarding/PhoneStep';
import { StoryFlow } from '@web/components/auth/story/StoryFlow';
import { hasSeenStory, markStorySeen } from '@web/components/auth/story/story-seen';
import { useSignIn } from '@web/components/auth/use-sign-in';
import { cancelPendingGoogleLink, type fetchMe } from '@web/lib/api';
import {
  clearPendingGoogleState,
  readPendingGoogleState,
  savePendingGoogleState,
  type PendingGoogleState,
} from '@web/lib/http';
import { APP_SHORT_NAME_AR } from '@web/lib/navigation';
import { queryKeys } from '@web/lib/query-keys';
import { useMe } from '@web/lib/use-shell';

/** Sign-in, one question per screen: the phone number, then an admin's password, WhatsApp or a one-time code. */
export function SignInFlow() {
  const qc = useQueryClient();
  const { data: meData } = useMe();
  const canClose = meData !== undefined && !meData.inviteOnly;
  const [localPendingGoogle, setLocalPendingGoogle] = useState<PendingGoogleState | null>(() => readPendingGoogleState());
  const pendingGoogle = meData?.pendingGoogle ?? localPendingGoogle;
  const s = useSignIn({ linkPendingGoogle: Boolean(pendingGoogle) });
  const { otp } = s;
  const [view, setView] = useState<'intro' | 'story' | 'phone'>(() =>
    otp || pendingGoogle || hasSeenStory() ? 'phone' : 'intro',
  );

  useEffect(() => {
    if (meData === undefined) return;
    if (meData.pendingGoogle) {
      savePendingGoogleState(meData.pendingGoogle);
      setLocalPendingGoogle(meData.pendingGoogle);
      if (!otp) setView((v) => (v === 'intro' ? 'phone' : v));
    } else {
      clearPendingGoogleState();
      setLocalPendingGoogle(null);
    }
  }, [meData, otp]);

  const openStory = () => setView('story');
  const continueByPhone = () => {
    markStorySeen();
    setView('phone');
    document.getElementById('page-content')?.focus({ preventScroll: true });
  };
  const handlePendingGoogle = (pending: PendingGoogleState) => {
    markStorySeen();
    setLocalPendingGoogle(pending);
    setView('phone');
    window.setTimeout(() => s.phoneInput.current?.focus());
  };
  const handleCancelPendingGoogle = () => {
    clearPendingGoogleState();
    setLocalPendingGoogle(null);
    qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (current) => {
      if (!current) return current;
      const next = { ...current };
      delete next.pendingGoogle;
      return next;
    });
    void cancelPendingGoogleLink().catch(() => undefined);
    window.setTimeout(() => s.phoneInput.current?.focus());
  };
  if (!otp && view === 'story') return <StoryFlow onDone={continueByPhone} />;
  if (!otp && view === 'intro') {
    return (
      <MarketIntro
        onPhone={continueByPhone}
        onStory={openStory}
        onPendingGoogle={handlePendingGoogle}
      />
    );
  }
  if (!otp) {
    return (
      <OnboardingFrame hero={<BrandHero />} step={1} stepKey="phone" closable={canClose}>
        <PhoneStep
          s={s}
          onOpenStory={openStory}
          pendingGoogle={pendingGoogle}
          onCancelPendingGoogle={handleCancelPendingGoogle}
          onPendingGoogle={handlePendingGoogle}
        />
      </OnboardingFrame>
    );
  }
  if (otp.passwordRequired) {
    return (
      <OnboardingFrame hero={<KeyHero />} step={2} stepKey="password" closable={canClose}>
        <PasswordStep s={s} />
      </OnboardingFrame>
    );
  }
  return (
    <OnboardingFrame
      hero={<MessageHero text={s.waitsForStaff ? `طلب دخول إلى ${APP_SHORT_NAME_AR}` : 'رمز التحقق'} />}
      step={2}
      stepKey={s.waitsForStaff ? 'whatsapp' : 'code'}
      closable={canClose}
    >
      {s.waitsForStaff ? <WhatsappConfirm s={s} otp={otp} /> : <CodeConfirm s={s} otp={otp} />}
    </OnboardingFrame>
  );
}
