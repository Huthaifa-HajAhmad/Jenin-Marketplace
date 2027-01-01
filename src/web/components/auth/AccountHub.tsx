import { GoogleAccess, GoogleLinkedCard } from '@web/components/auth/GoogleAccess';
import { VerifyAccountPhone } from '@web/components/auth/VerifyAccountPhone';
import { useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { ChangePassword } from '@web/components/auth/ChangePassword';
import { EditProfileForm } from '@web/components/auth/EditProfileForm';
import { useEndSession } from '@web/components/auth/use-end-session';
import { Badge, Button, Card, Disclosure } from '@web/components/ui';
import { AvatarInitial } from '@web/components/ui/shell/AccountMenu';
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
  admin_not_allowed: 'تعذّر ربط حساب Google. يمكنك المحاولة من إعدادات الأمان.',
  conflict: 'تم الدخول بنجاح، لكن تعذّر ربط Google لأن أحد الحسابين مرتبط بحساب آخر.',
};

const GROUPS: ReadonlyArray<{ title: string; paths: readonly string[] }> = [
  { title: 'الإدارة', paths: ['/admin', '/reports'] },
  { title: 'البيع', paths: ['/my-listings', '/statement'] },
  { title: 'التسوّق', paths: ['/favorites'] },
  { title: 'المساهمات', paths: ['/donations'] },
  { title: 'المتابعة والدعم', paths: ['/notifications', '/disputes', '/reviews', '/help'] },
];

function ProfileHeader({ user, onEdit, editButtonRef }: { user: AuthUser; onEdit: () => void; editButtonRef: React.RefObject<HTMLButtonElement | null> }) {
  const roleLabel = user.role === 'admin'
    ? 'مشرف المنصة'
    : user.role === 'staff'
      ? 'فريق الإدارة'
      : user.isApprovedMerchant
        ? (
          <>
            محل موثّق{user.shopName ? <> (<bdi>{user.shopName}</bdi>)</> : null}
          </>
        )
        : null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <AvatarInitial name={user.aliasName} />
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="max-w-full truncate text-heading font-bold text-ink"><bdi>{user.aliasName}</bdi></span>
            {roleLabel && (
              <Badge tone={user.role === 'staff' ? 'info' : 'brand'} icon={user.role !== 'user' ? ShieldCheck : undefined}>
                {roleLabel}
              </Badge>
            )}
          </div>
          {user.phoneMasked && user.phoneMasked !== 'غير مؤكد' ? (
            <p className="text-caption text-ink-muted">
              <span>{user.phoneVerified ? 'رقم الهاتف الموثّق' : 'رقم الهاتف'}</span>:{' '}
              <bdi dir="ltr" className="tabular-nums">{user.phoneMasked}</bdi> · <bdi>{user.area}</bdi>
            </p>
          ) : (
            <p className="text-caption text-ink-muted"><bdi>{user.area}</bdi></p>
          )}
        </div>
      </div>
      <Button ref={editButtonRef} type="button" variant="secondary" size="sm" onClick={onEdit}>
        تعديل البيانات
      </Button>
    </div>
  );
}

function AccountRows({ user }: { user: AuthUser }) {
  const idPrefix = useId();
  const isStaff = user.role !== 'user';
  const { data: counts } = useNavCounts(user.id);
  const byPath = new Map(ACCOUNT_NAV.filter((item) => isStaff || !item.staffOnly).map((item) => [item.to, item]));
  return (
    <nav aria-label="خدمات حسابي" className="space-y-group lg:hidden">
      {GROUPS.map((group) => {
        const rows = group.paths.map((p) => byPath.get(p)).filter((r): r is NonNullable<typeof r> => Boolean(r));
        if (rows.length === 0) return null;
        return (
          <section key={group.title} className="space-y-tight">
            <h3 className="text-caption font-semibold text-ink-muted">{group.title}</h3>
            <ul className="list-none divide-y divide-line rounded-tile bg-sunken/60 p-tight">
              {rows.map((row) => {
                const countId = `${idPrefix}${row.to.replace('/', '-')}`;
                const count = navCount(row.count, counts, isStaff);
                return (
                  <li key={row.to}>
                    <Link
                      to={row.to}
                      aria-describedby={count > 0 ? countId : undefined}
                      className="flex min-h-12 items-center gap-group rounded-control px-related py-tight text-subhead font-medium text-ink no-underline transition-colors hover:bg-brand-soft active:bg-brand-soft"
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-brand">
                        <row.icon className="size-5" aria-hidden="true" />
                      </span>
                      <span className="flex-1">{row.label}</span>
                      <CountBadge count={count} descriptionId={countId} />
                      <ChevronLeft className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}

function AccountDeletion({ isPending, error, onDelete }: { isPending: boolean; error: string | undefined; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="space-y-3 border-t border-line pt-3">
      <p className="text-caption font-semibold text-ink">الخصوصية وحذف الحساب</p>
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
  );
}

/** The signed-in user's account page: compact identity, grouped services, and folded security settings. */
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
  const adminHasPassword = user.hasPassword ?? !user.needsPassword;
  const requiresPasswordToUnlink = user.phoneVerified && user.role === 'admin' && !adminHasPassword;
  const canUnlinkGoogle = user.phoneVerified && !requiresPasswordToUnlink;

  return (
    <div className="mx-auto max-w-lg">
      <Card className="space-y-cluster">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-title font-bold text-ink">حسابي</h1>
          <h2 ref={heading} tabIndex={-1} className="flex items-center gap-1.5 text-caption font-semibold text-brand">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            حسابك موثّق وجاهز
          </h2>
        </div>
        {editing ? (
          <EditProfileForm user={user} onCancel={() => closeEdit(false)} onSaved={() => closeEdit(true)} />
        ) : (
          <ProfileHeader
            user={user}
            editButtonRef={editButtonRef}
            onEdit={() => {
              setProfileSaved(false);
              setEditing(true);
            }}
          />
        )}
        {googleOutcome && <NoticeBanner>{GOOGLE_OUTCOME_NOTICES[googleOutcome]}</NoticeBanner>}
        {profileSaved && !editing && <NoticeBanner>تم تحديث بيانات حسابك.</NoticeBanner>}
        {phoneVerifiedNotice && (
          <div ref={phoneNoticeRef} tabIndex={-1} className="outline-none">
            <NoticeBanner>تم توثيق رقم هاتفك بنجاح.</NoticeBanner>
          </div>
        )}
        <AccountRows user={user} />
        <Disclosure label="الأمان وإعدادات الحساب">
          <div className="space-y-group pt-related">
            {user.googleLinked ? (
              <GoogleLinkedCard canUnlink={canUnlinkGoogle} requiresPasswordToUnlink={requiresPasswordToUnlink} />
            ) : (
              <GoogleAccess link />
            )}
            {user.role === 'user' && !user.phoneVerified && (
              <VerifyAccountPhone
                onVerified={() => {
                  setPhoneVerifiedNotice(true);
                  window.setTimeout(() => phoneNoticeRef.current?.focus());
                }}
              />
            )}
            {user.role === 'admin' && <ChangePassword hasPassword={adminHasPassword} />}
            {user.role === 'user' && (
              <AccountDeletion
                isPending={end.isPending}
                error={end.variables === true ? end.error?.message : undefined}
                onDelete={() => end.mutate(true)}
              />
            )}
          </div>
        </Disclosure>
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
      </Card>
    </div>
  );
}
