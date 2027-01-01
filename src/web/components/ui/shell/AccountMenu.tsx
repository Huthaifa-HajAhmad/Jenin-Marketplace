import { useId } from 'react';
import { ChevronDown, LogOut, UserRound } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@web/components/ui/shadcn/dropdown-menu';
import { useEndSession } from '@web/components/auth/use-end-session';
import { CountBadge } from '@web/components/ui/shell/CountBadge';
import type { AuthUser } from '@web/lib/api';
import { ACCOUNT_NAV, navCount, type NavItem } from '@web/lib/navigation';
import type { NavCountsDto } from '@web/lib/pilot-ops-api';
import { useMe } from '@web/lib/use-shell';

/**
 * The first letter of the alias, shown in a round avatar. The dot says something is waiting in the account.
 * On an olive background (`data-on-brand`) the avatar turns ivory, otherwise its circle would disappear.
 */
export function AvatarInitial({ name, hasNews = false }: { name: string; hasNews?: boolean }) {
  return (
    <span aria-hidden="true" className="relative flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-caption font-bold text-white in-[[data-on-brand]]:bg-canvas in-[[data-on-brand]]:text-brand">
      {name.trim().charAt(0) || '؟'}
      {hasNews && <span className="absolute -top-0.5 -end-0.5 size-2.5 rounded-full bg-accent ring-2 ring-surface" />}
    </span>
  );
}

/** Desktop account button (1024px and up): opens a short menu of account services and sign-out. */
export function AccountMenu({ user, counts, isStaff }: { user: AuthUser; counts: NavCountsDto | undefined; isStaff: boolean }) {
  const unread = navCount('account', counts, isStaff);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="group relative inline-flex h-11 max-w-36 items-center xl:max-w-56 gap-2 rounded-full ps-1.5 pe-3 text-subhead font-medium text-canvas transition-[background-color] duration-150 hover:bg-white/10 data-[state=open]:bg-white/15">
        <AvatarInitial name={user.aliasName} hasNews={unread > 0} />
        <span className="truncate">{user.aliasName}</span>
        <ChevronDown className="size-4 shrink-0 transition-transform duration-200 ease-out-strong group-data-[state=open]:rotate-180" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <DropdownMenuItem asChild>
          <Link to="/auth">
            <UserRound aria-hidden="true" />
            <span>حسابي</span>
          </Link>
        </DropdownMenuItem>
        {ACCOUNT_NAV.filter((item) => isStaff || !item.staffOnly).map((item) => (
          <MenuLink key={item.to} item={item} count={navCount(item.count, counts, isStaff)} />
        ))}
        <DropdownMenuSeparator />
        <SignOutItem />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MenuLink({ item, count }: { item: NavItem; count: number }) {
  const descriptionId = useId();
  const Icon = item.icon;
  return (
    <DropdownMenuItem asChild>
      <Link to={item.to} aria-describedby={count > 0 ? descriptionId : undefined}>
        <Icon aria-hidden="true" />
        <span className="flex-1">{item.label}</span>
        <CountBadge count={count} descriptionId={descriptionId} />
      </Link>
    </DropdownMenuItem>
  );
}

/** Sign-out stays inside the open menu, so a failed sign-out can show its reason there. */
function SignOutItem() {
  const navigate = useNavigate();
  const { data } = useMe();
  const signOut = useEndSession();
  return (
    <>
      <DropdownMenuItem
        variant="danger"
        disabled={signOut.isPending}
        onSelect={(event) => {
          event.preventDefault();
          signOut.mutate(false, { onSuccess: () => navigate(data?.inviteOnly ? '/auth' : '/') });
        }}
      >
        <LogOut aria-hidden="true" />
        <span>تسجيل الخروج</span>
      </DropdownMenuItem>
      {signOut.isError && (
        <p role="alert" className="px-3 py-2 text-caption text-danger">
          {signOut.error.message}
        </p>
      )}
    </>
  );
}
