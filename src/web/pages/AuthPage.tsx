import { useQuery } from '@tanstack/react-query';
import { AccountHub } from '@web/components/auth/AccountHub';
import { SignInForm } from '@web/components/auth/SignInForm';
import { fetchMe } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

export function AuthPage() {
  const { data } = useQuery({ queryKey: queryKeys.me(), queryFn: fetchMe });
  return data?.user ? <AccountHub user={data.user} /> : <SignInForm />;
}
