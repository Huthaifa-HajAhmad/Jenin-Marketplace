import { useQuery } from '@tanstack/react-query';
import { Navigate, useLocation } from 'react-router-dom';
import { AccountHub } from '@web/components/auth/AccountHub';
import { isOnboardingView } from '@web/components/auth/onboarding/is-onboarding';
import { ProfileStep } from '@web/components/auth/onboarding/ProfileStep';
import { WelcomeStep } from '@web/components/auth/onboarding/WelcomeStep';
import { SignInFlow } from '@web/components/auth/SignInFlow';
import { fetchMe } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';
import { SIGN_IN_AND_RETURN, readReturnPath } from '@web/lib/return-path';

export function AuthPage() {
  const { data } = useQuery({ queryKey: queryKeys.me(), queryFn: fetchMe });
  const { pathname, search, state } = useLocation();
  const user = data?.user;
  if (!user) return <SignInFlow />;
  if (!user.isAdultConfirmed) return <ProfileStep user={user} />;
  if (isOnboardingView(user, state)) return <WelcomeStep user={user} />;
  if (pathname + search === SIGN_IN_AND_RETURN) return <Navigate to={readReturnPath()} replace />;
  return <AccountHub user={user} />;
}
