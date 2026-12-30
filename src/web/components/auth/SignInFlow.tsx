import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CodeConfirm, WhatsappConfirm } from '@web/components/auth/onboarding/ConfirmStep';
import { GoogleProfileStep } from '@web/components/auth/onboarding/GoogleProfileStep';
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
  hasGoogleAuthHint,
  readPendingGoogleState,
  saveGoogleAuthHint,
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
  const [confirmGoogleLink, setConfirmGoogleLink] = useState(false);
  const pendingConfirmationId = pendingGoogle?.confirmationId;
  useEffect(() => {
    setConfirmGoogleLink(false);
  }, [pendingConfirmationId]);
  const s = useSignIn({ confirmedGoogleId: confirmGoogleLink ? pendingConfirmationId : undefined });
  const { otp } = s;
  const userChosePhoneRef = useRef(false);
  const storyReturnRef = useRef<'intro' | 'phone'>('phone');
  const phoneValueRef = useRef(s.phone);
  phoneValueRef.current = s.phone;
  const [view, setView] = useState<'intro' | 'story' | 'google-profile' | 'phone'>(() => {
    if (otp) return 'phone';
    if (pendingGoogle?.mode === 'signup') return 'google-profile';
    if (pendingGoogle?.mode === 'link') return 'phone';
    if (hasSeenStory() && !(meData ? Boolean(meData.googleClientId) : hasGoogleAuthHint())) return 'phone';
    return 'intro';
  });

  useEffect(() => {
    if (meData === undefined) return;
    saveGoogleAuthHint(Boolean(meData.googleClientId));
    if (meData.pendingGoogle) {
      savePendingGoogleState(meData.pendingGoogle);
      setLocalPendingGoogle(meData.pendingGoogle);
      if (!otp) {
        const target = meData.pendingGoogle.mode === 'signup' ? 'google-profile' : 'phone';
        setView((v) =>
          v === 'intro' || v === 'story' || (target === 'google-profile' && v === 'phone') ? target : v,
        );
      }
    } else {
      clearPendingGoogleState();
      setLocalPendingGoogle(null);
      setView((v) => {
        if (v === 'google-profile') {
          return hasSeenStory() && !meData.googleClientId ? 'phone' : 'intro';
        }
        if (!otp) {
          if (meData.googleClientId && v === 'phone' && !userChosePhoneRef.current && !phoneValueRef.current.trim()) {
            return 'intro';
          }
          if (!meData.googleClientId && hasSeenStory() && v === 'intro') {
            return 'phone';
          }
        }
        return v;
      });
    }
  }, [meData, otp]);

  const openStory = (from: 'intro' | 'phone') => {
    storyReturnRef.current = from === 'intro' && Boolean(meData?.googleClientId) ? 'intro' : 'phone';
    setView('story');
  };
  const continueByPhone = () => {
    userChosePhoneRef.current = true;
    s.request.reset();
    markStorySeen();
    setView('phone');
    document.getElementById('page-content')?.focus({ preventScroll: true });
  };
  const finishStory = () => {
    markStorySeen();
    if (storyReturnRef.current === 'intro') {
      setView('intro');
      return;
    }
    continueByPhone();
  };
  const backToGoogle = () => {
    userChosePhoneRef.current = false;
    setView('intro');
  };
  const handlePendingGoogle = (pending: PendingGoogleState) => {
    markStorySeen();
    setLocalPendingGoogle(pending);
    if (pending.mode === 'signup') {
      setView('google-profile');
      return;
    }
    setView('phone');
    window.setTimeout(() => s.phoneInput.current?.focus());
  };
  const handleSwitchToPhoneLink = (phone: string) => {
    userChosePhoneRef.current = true;
    s.request.reset();
    const base = pendingGoogle ?? { label: null, expiresAt: new Date(Date.now() + 600_000).toISOString(), mode: 'link' as const };
    const nextPending: PendingGoogleState = { ...base, mode: 'link' };
    savePendingGoogleState(nextPending);
    setLocalPendingGoogle(nextPending);
    qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (current) =>
      current ? { ...current, pendingGoogle: nextPending } : current);
    s.setPhone(phone);
    setView('phone');
    window.setTimeout(() => s.phoneInput.current?.focus());
  };
  const handleCancelPendingGoogle = () => {
    const wasSignup = view === 'google-profile';
    clearPendingGoogleState();
    setLocalPendingGoogle(null);
    qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (current) => {
      if (!current) return current;
      const next = { ...current };
      delete next.pendingGoogle;
      return next;
    });
    void cancelPendingGoogleLink().catch(() => undefined);
    if (wasSignup) {
      userChosePhoneRef.current = false;
      setView('intro');
      return;
    }
    window.setTimeout(() => s.phoneInput.current?.focus());
  };
  if (!otp && view === 'story') return <StoryFlow onDone={finishStory} />;
  if (!otp && view === 'google-profile' && pendingGoogle) {
    return (
      <GoogleProfileStep
        pendingGoogle={pendingGoogle}
        onCancel={handleCancelPendingGoogle}
        onSwitchToPhoneLink={handleSwitchToPhoneLink}
        closable={canClose}
      />
    );
  }
  if (!otp && view === 'intro') {
    return (
      <MarketIntro
        onPhone={continueByPhone}
        onStory={() => openStory('intro')}
        onPendingGoogle={handlePendingGoogle}
        closable={canClose}
      />
    );
  }
  if (!otp) {
    return (
      <OnboardingFrame hero={<BrandHero />} step={1} stepKey="phone" closable={canClose}>
        <PhoneStep
          s={s}
          onOpenStory={() => openStory('phone')}
          pendingGoogle={pendingGoogle}
          onCancelPendingGoogle={handleCancelPendingGoogle}
          onBackToGoogle={backToGoogle}
        />
      </OnboardingFrame>
    );
  }
  if (otp.passwordRequired) {
    return (
      <OnboardingFrame hero={<KeyHero />} step={2} stepKey="password" closable={canClose}>
        <PasswordStep s={s} pendingGoogle={pendingGoogle} onCancelPendingGoogle={handleCancelPendingGoogle} />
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
      {s.waitsForStaff ? (
        <WhatsappConfirm
          s={s}
          otp={otp}
          pendingGoogle={pendingGoogle}
          confirmGoogleLink={confirmGoogleLink}
          onConfirmGoogleLinkChange={setConfirmGoogleLink}
          onCancelPendingGoogle={handleCancelPendingGoogle}
        />
      ) : (
        <CodeConfirm
          s={s}
          otp={otp}
          pendingGoogle={pendingGoogle}
          confirmGoogleLink={confirmGoogleLink}
          onConfirmGoogleLinkChange={setConfirmGoogleLink}
          onCancelPendingGoogle={handleCancelPendingGoogle}
        />
      )}
    </OnboardingFrame>
  );
}
