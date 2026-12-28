import { isAccountVerified } from '@web/lib/auth-api';
import { useMe } from '@web/lib/use-shell';

/**
 * The signed-in user as a page sees it: the shared "me" query plus the facts pages check most.
 * It reuses the app shell's query settings, so opening a page does not ask the server again
 * for an account loaded a moment ago.
 */
export function useAccount() {
  const me = useMe();
  const user = me.data?.user ?? null;
  return {
    me,
    user,
    userId: user?.id ?? null,
    isStaff: user?.role === 'staff' || user?.role === 'admin',
    verified: isAccountVerified(user),
  };
}
