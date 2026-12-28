import { GoogleAccess, GoogleLinkedCard } from '@web/components/auth/GoogleAccess';
import { VerifyAccountPhone } from '@web/components/auth/VerifyAccountPhone';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, ChevronLeft, Layers, Package, PlusCircle, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { ChangePassword } from '@web/components/auth/ChangePassword';
import { EditProfileForm } from '@web/components/auth/EditProfileForm';
import { useEndSession } from '@web/components/auth/use-end-session';
import { Badge, Button, Card } from '@web/components/ui';
import { CountBadge } from '@web/components/ui/shell/CountBadge';
import type { AuthUser } from '@web/lib/api';
import {
  clearGoogleLinkOutcome,
  readGoogleLinkOutcome,
  type GoogleLinkOutcome,
} from '@web/lib/http';
import { ACCOUNT_NAV, navCount } from '@web/lib/navigation';
import { useNavCounts } from '@web/lib/use-shell';

const GOOGLE_OUTCOME_NOTICES: Record<GoogleLinkOutcome, string> = {
  linked: 'تم ربط حساب Google بحسابك تلقائياً.',
  admin_not_allowed: 'حسابات الإدارة لا تدعم الربط مع Google.',
  conflict: 'تم الدخول بنجاح، لكن تعذّر ربط Google لأن أحد الحسابين مرتبط بحساب آخر.',
};

function ProfileSummary({ user }: { user: AuthUser }) {
  const accountTypeLabel =
    user.role === 'admin'
      ? 'مشرف المنصة'
      : user.role === 'staff'
        ? 'فريق الإدارة'
        : user.isApprovedMerchant
          ? `محل موثّق${user.shopName ? ` (${user.shopName})` : ''}`
          : 'حساب شخصي';
  const tiles: Array<[string, ReactNode]> = [
    ['اسم المستخدم', user.aliasName],
    [user.phoneVerified ? 'رقم الهاتف الموثّق' : 'رقم الهاتف', <bdi key="phone" dir="ltr" className="whitespace-nowrap tabular-nums">{user.phoneMasked}</bdi>],
    ['المنطقة', user.area],
    ['حالة الحساب', accountTypeLabel],
  ];
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(8.25rem,34%)),1fr))] gap-2 lg:grid-cols-2">
      {tiles.map(([label, value]) => (
        <div key={label} className="min-w-0 rounded-tile bg-sunken p-3">
          <dt className="text-caption text-ink-muted">{label}</dt>
          <dd className="text-subhead font-semibold text-ink [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function AccountRows({ user }: { user: AuthUser }) {
  const idPrefix = useId();
  const isStaff = user.role !== 'user';
  const { data: counts } = useNavCounts(user.id);
  const accountNav = ACCOUNT_NAV.filter((item) => isStaff || !item.staffOnly);
  const adminRow = accountNav.find((item) => item.to === '/admin');
  const otherAccountNav = accountNav.filter((item) => item.to !== '/admin');
  const sidebarRoutes = new Set(accountNav.map((item) => item.to));
  const rows = [
    ...(isStaff && adminRow ? [adminRow] : []),
    { to: '/orders', label: 'طلباتي', icon: Package, count: 'orders' as const },
    { to: '/sell', label: 'أضف قطعة جديدة', icon: PlusCircle, count: undefined },
    { to: '/my-listings', label: 'إعلاناتي', icon: Layers, count: undefined },
    ...otherAccountNav,
  ];
  return (
    <nav aria-label="خدمات حسابي">
      <ul className="list-none divide-y divide-line p-0">
        {rows.map((row) => {
          const countId = `${idPrefix}${row.to.replace('/', '-')}`;
          const count = navCount(row.count, counts, isStaff);
          const duplicateOnDesktop = sidebarRoutes.has(row.to);
          return (
            <li key={row.to} className={duplicateOnDesktop ? 'lg:hidden' : undefined}>
              <Link
                to={row.to}
                aria-describedby={count > 0 ? countId : undefined}
                className="flex min-h-14 items-center gap-3 text-subhead font-medium text-ink no-underline"
              >
                <row.icon className="size-5 shrink-0 text-ink-muted" aria-hidden="true" />
                <span className="flex-1">{row.label}</span>
                <CountBadge count={count} descriptionId={countId} />
                <ChevronLeft className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function AccountDeletion({ isPending, error, onDelete }: { isPending: boolean; error: string | undefined; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <details className="border-t border-line pt-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-subhead font-semibold text-ink">
        الخصوصية وحذف الحساب
      </summary>
      <div className="space-y-3 pt-2">
        <ul className="space-y-1 ps-5 text-caption text-ink-muted">
          <li>يُحذف رقم هاتفك وملفك وبحوثك المحفوظة، وتُؤرشف إعلاناتك، وتُسجَّل خروجك من كل الأجهزة.</li>
          <li>تبقى سجلات المعاملات والرسائل والصور والنسخ الاحتياطية.</li>
          <li>أكمل معاملاتك المعلّقة أولاً. لا يمكن التراجع عن الحذف.</li>
        </ul>
        {confirming ? (
          <div role="group" aria-label="تأكيد حذف الحساب" className="grid gap-2 sm:flex">
            <Button variant="secondary" disabled={isPending} onClick={() => setConfirming(false)} fullWidthOnMobile>
              إلغاء الحذف
            </Button>
            <Button variant="danger" disabled={isPending} onClick={onDelete} fullWidthOnMobile>
              تأكيد حذف الحساب
            </Button>
          </div>
        ) : (
          <Button variant="danger" onClick={() => setConfirming(true)} fullWidthOnMobile>
            حذف الحساب نهائياً
          </Button>
        )}
        <ErrorBanner message={error} />
      </div>
    </details>
  );
}

/** The signed-in user's account page: profile, account links, sign-out and account deletion. */
export function AccountHub({ user }: { user: AuthUser }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const phoneNoticeRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [phoneVerifiedNotice, setPhoneVerifiedNotice] = useState(false);
  const [googleOutcome] = useState(() => readGoogleLinkOutcome());
  useEffect(() => {
    heading.current?.focus();
    clearGoogleLinkOutcome();
  }, []);
  const end = useEndSession();
  const closeEdit = (saved: boolean) => {
    setEditing(false);
    if (saved) setProfileSaved(true);
    window.setTimeout(() => editButtonRef.current?.focus());
  };

  return (
    <div className="mx-auto max-w-lg">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-title font-bold text-ink">حسابي</h1>
          {user.role === 'admin' && <Badge tone="brand" icon={ShieldCheck}>مشرف المنصة</Badge>}
          {user.role === 'staff' && <Badge tone="info" icon={ShieldCheck}>فريق الإدارة</Badge>}
        </div>
        <h2 ref={heading} tabIndex={-1} className="flex items-center gap-2 text-heading font-semibold text-brand">
          <CheckCircle2 className="size-5" aria-hidden="true" />
          حسابك موثّق وجاهز
        </h2>
        <ProfileSummary user={user} />
        {googleOutcome && <NoticeBanner>{GOOGLE_OUTCOME_NOTICES[googleOutcome]}</NoticeBanner>}
        {profileSaved && !editing && <NoticeBanner>تم تحديث بيانات حسابك.</NoticeBanner>}
        {phoneVerifiedNotice && (
          <div ref={phoneNoticeRef} tabIndex={-1} className="outline-none">
            <NoticeBanner>تم توثيق رقم هاتفك بنجاح.</NoticeBanner>
          </div>
        )}
        {editing ? (
          <EditProfileForm
            user={user}
            onCancel={() => closeEdit(false)}
            onSaved={() => closeEdit(true)}
          />
        ) : (
          <Button
            ref={editButtonRef}
            type="button"
            variant="secondary"
            onClick={() => {
              setProfileSaved(false);
              setEditing(true);
            }}
            fullWidthOnMobile
          >
            تعديل البيانات
          </Button>
        )}
        {user.role === 'user' && !user.phoneVerified && (
          <VerifyAccountPhone
            onVerified={() => {
              setPhoneVerifiedNotice(true);
              window.setTimeout(() => phoneNoticeRef.current?.focus());
            }}
          />
        )}
        {user.role === 'user' && (user.googleLinked ? <GoogleLinkedCard canUnlink={user.phoneVerified} /> : <GoogleAccess link />)}
        <AccountRows user={user} />
        {user.role === 'admin' && <ChangePassword />}
        <Button
          variant="ghost"
          className="text-danger! hover:bg-danger-soft!"
          disabled={end.isPending}
          onClick={() => end.mutate(false)}
          fullWidthOnMobile
        >
          تسجيل الخروج
        </Button>
        {end.variables === false && <ErrorBanner message={end.error?.message} />}
        {user.role === 'user' && (
          <AccountDeletion
            isPending={end.isPending}
            error={end.variables === true ? end.error?.message : undefined}
            onDelete={() => end.mutate(true)}
          />
        )}
      </Card>
    </div>
  );
}
