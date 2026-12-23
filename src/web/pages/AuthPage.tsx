import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { AccountHub } from '@web/components/auth/AccountHub';
import { isOnboardingView } from '@web/components/auth/onboarding/is-onboarding';
import { ProfileStep } from '@web/components/auth/onboarding/ProfileStep';
import { WelcomeStep } from '@web/components/auth/onboarding/WelcomeStep';
import { SignInFlow } from '@web/components/auth/SignInFlow';
import { fetchMe } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

export function AuthPage() {
  const { data } = useQuery({ queryKey: queryKeys.me(), queryFn: fetchMe });
  const { state } = useLocation();
  const user = data?.user;
  if (!user) return <SignInFlow />;
  if (!user.isAdultConfirmed) return <ProfileStep user={user} />;
  if (isOnboardingView(user, state)) return <WelcomeStep user={user} />;
  return <AccountHub user={user} />;
}
