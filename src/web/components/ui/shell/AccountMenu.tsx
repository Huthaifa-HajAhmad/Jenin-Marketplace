import { useId } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, LogOut, UserRound } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@web/components/ui/shadcn/dropdown-menu';
import { CountBadge } from '@web/components/ui/shell/CountBadge';
import { logout, type AuthUser } from '@web/lib/api';
import { ACCOUNT_NAV, navCount, type NavItem } from '@web/lib/navigation';
import type { NavCountsDto } from '@web/lib/pilot-ops-api';

/** The first letter of the alias, shown in a round avatar. */
export function AvatarInitial({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-caption font-bold text-white">
      {name.trim().charAt(0) || '؟'}
    </span>
  );
}

/** Desktop account button (1024px and up): opens a short menu of account services and sign-out. */
export function AccountMenu({ user, counts, isStaff }: { user: AuthUser; counts: NavCountsDto | undefined; isStaff: boolean }) {
  const unread = navCount('account', counts, isStaff);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="group relative inline-flex h-11 max-w-56 items-center gap-2 rounded-full ps-1.5 pe-3 text-subhead font-medium text-ink transition-[background-color] duration-150 hover:bg-sunken data-[state=open]:bg-sunken">
        <AvatarInitial name={user.aliasName} />
        <span className="truncate">{user.aliasName}</span>
        <ChevronDown className="size-4 shrink-0 text-ink-muted transition-transform duration-200 ease-out-strong group-data-[state=open]:rotate-180" aria-hidden="true" />
        {unread > 0 && <span aria-hidden="true" className="absolute top-1 start-7 size-2.5 rounded-full bg-accent ring-2 ring-surface" />}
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
  const queryClient = useQueryClient();
  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.clear();
      navigate('/');
    },
  });
  return (
    <>
      <DropdownMenuItem
        variant="danger"
        disabled={signOut.isPending}
        onSelect={(event) => {
          event.preventDefault();
          signOut.mutate();
        }}
      >
        <LogOut aria-hidden="true" />
        <span>تسجيل الخروج</span>
      </DropdownMenuItem>
      {signOut.isError && (
        <p role="alert" className="m-0 px-3 py-2 text-caption text-danger">
          {signOut.error.message}
        </p>
      )}
    </>
  );
}
