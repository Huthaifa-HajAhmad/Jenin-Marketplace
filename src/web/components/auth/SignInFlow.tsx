import { CodeConfirm, WhatsappConfirm } from '@web/components/auth/onboarding/ConfirmStep';
import { BrandHero, MessageHero } from '@web/components/auth/onboarding/hero-glyphs';
import { OnboardingFrame } from '@web/components/auth/onboarding/OnboardingFrame';
import { PhoneStep } from '@web/components/auth/onboarding/PhoneStep';
import { useSignIn } from '@web/components/auth/use-sign-in';
import { APP_SHORT_NAME_AR } from '@web/lib/navigation';

/** Sign-in, one question per screen: the phone number, then WhatsApp or a one-time code. */
export function SignInFlow() {
  const s = useSignIn();
  const { otp } = s;
  if (!otp) {
    return (
      <OnboardingFrame hero={<BrandHero />} step={1} stepKey="phone">
        <PhoneStep s={s} />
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
