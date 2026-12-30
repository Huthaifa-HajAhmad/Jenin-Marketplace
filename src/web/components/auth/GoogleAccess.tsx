import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { useEnterAccount } from '@web/components/auth/use-enter-account';
import { Badge, Button } from '@web/components/ui';
import { Skeleton } from '@web/components/ui/shadcn/skeleton';
import { unlinkGoogleAccount, type fetchMe } from '@web/lib/api';
import { cn } from '@web/lib/cn';
import {
  apiFetch,
  clearInviteToken,
  savePendingGoogleState,
  type PendingGoogleState,
} from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';
import { useMe } from '@web/lib/use-shell';

type GoogleIdentity = {
  initialize(options: { client_id: string; callback: (result: { credential: string }) => void }): void;
  renderButton(
    container: HTMLElement,
    options: { locale: string; size: string; text: string; shape?: string; theme?: string },
  ): void;
};

declare global {
  interface Window { google?: { accounts: { id: GoogleIdentity } } }
}

type GoogleAuthResponse =
  | (Awaited<ReturnType<typeof fetchMe>> & { pendingLink?: false })
  | {
      pendingLink: true;
      pendingMode?: 'link' | 'signup';
      googleLabel: string | null;
      suggestedName?: string | null;
      expiresAt: string;
    };

const GSI_SRC = 'https://accounts.google.com/gsi/client';

let loading: Promise<GoogleIdentity> | undefined;
let initializedId: GoogleIdentity | null = null;
let initializedClientId: string | null = null;
let activeCallback: ((credential: string) => void) | null = null;

function loadGoogle() {
  if (loading && !document.querySelector(`script[src="${GSI_SRC}"]`)) {
    loading = undefined;
    initializedId = null;
    initializedClientId = null;
  }
  loading ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GSI_SRC;
    script.async = true;
    const fail = () => {
      script.remove();
      loading = undefined;
      reject();
    };
    script.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : fail());
    script.onerror = fail;
    document.head.append(script);
  });
  return loading;
}

export function GoogleMark({ className = 'size-5 shrink-0' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

export function GoogleLinkedCard({ canUnlink = true }: { canUnlink?: boolean }) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const unlink = useMutation({
    mutationFn: unlinkGoogleAccount,
    onSuccess: () => {
      setConfirming(false);
      qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (current) =>
        current?.user ? { ...current, user: { ...current.user, googleLinked: false } } : current);
    },
  });
  return (
    <div className="space-y-2 rounded-tile bg-brand-soft/60 p-4 ring-1 ring-inset ring-brand-line">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-subhead font-semibold text-ink">
          <GoogleMark className="size-5 shrink-0" />
          <span>حساب Google</span>
        </div>
        <Badge tone="brand" icon={CheckCircle2}>مرتبط</Badge>
      </div>
      <p role="status" className="text-caption font-medium text-ink">حساب Google مرتبط.</p>
      <p className="text-caption text-ink-muted">يمكنك الدخول به مباشرة في المرات القادمة.</p>
      {canUnlink ? (
        confirming ? (
          <div role="group" aria-label="تأكيد فك ربط Google" className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" disabled={unlink.isPending} onClick={() => setConfirming(false)}>
              إلغاء
            </Button>
            <Button variant="danger" size="sm" disabled={unlink.isPending} onClick={() => unlink.mutate()}>
              {unlink.isPending ? 'جارٍ الفك…' : 'تأكيد فك الربط'}
            </Button>
          </div>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
            فك الربط
          </Button>
        )
      ) : (
        <p className="text-caption text-ink-muted">
          لإلغاء ربط Google، وثّق رقم هاتفك من قسم تأكيد رقم الهاتف أعلاه أولاً.
        </p>
      )}
      <ErrorBanner message={unlink.error?.message} />
    </div>
  );
}

export function GoogleAccess({
  link = false,
  variant = 'secondary',
  onPendingLink,
}: {
  link?: boolean;
  variant?: 'primary' | 'secondary';
  onPendingLink?: (pending: PendingGoogleState) => void;
}) {
  const { data } = useMe();
  const qc = useQueryClient();
  const clientId = data?.googleClientId;
  const enterAccount = useEnterAccount();
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const { mutate, error, isPending } = useMutation({
    mutationFn: async (credential: string): Promise<GoogleAuthResponse | undefined> => {
      const options = { method: 'POST', body: JSON.stringify({ credential }) };
      if (link) {
        await apiFetch('/api/auth/google/link', options);
        return undefined;
      }
      return apiFetch<GoogleAuthResponse>('/api/auth/google', options);
    },
    onSuccess: (account) => {
      if (!account) {
        qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (current) =>
          current?.user ? { ...current, user: { ...current.user, googleLinked: true } } : current);
        return;
      }
      if ('pendingLink' in account && account.pendingLink) {
        const pending: PendingGoogleState = {
          label: account.googleLabel ?? null,
          suggestedName: account.suggestedName ?? null,
          mode: account.pendingMode ?? 'link',
          expiresAt: account.expiresAt,
        };
        savePendingGoogleState(pending);
        qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (current) =>
          current ? { ...current, pendingGoogle: pending } : current);
        onPendingLink?.(pending);
        return;
      }
      clearInviteToken();
      enterAccount(account);
    },
  });

  const mutateRef = useRef(mutate);
  useEffect(() => {
    mutateRef.current = mutate;
  }, [mutate]);

  useEffect(() => {
    const target = container.current;
    if (!target || !clientId) return;
    let active = true;
    const onCredential = (credential: string) => {
      if (active) mutateRef.current(credential);
    };
    activeCallback = onCredential;
    void loadGoogle()
      .then((id) => {
        if (!active) return;
        const gsi = window.google?.accounts?.id ?? id;
        if (initializedId !== gsi || initializedClientId !== clientId) {
          gsi.initialize({
            client_id: clientId,
            callback: ({ credential }) => activeCallback?.(credential),
          });
          initializedId = gsi;
          initializedClientId = clientId;
        }
        target.replaceChildren();
        gsi.renderButton(target, {
          locale: 'ar',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          theme: 'outline',
        });
        const frame = target.querySelector('iframe');
        const reveal = () => { if (active) setReady(true); };
        if (frame) frame.addEventListener('load', reveal, { once: true });
        window.setTimeout(reveal, 400);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (activeCallback === onCredential) activeCallback = null;
      target.replaceChildren();
    };
  }, [clientId]);

  if (!clientId) return null;

  const buttonSlot = !failed && (
    <div className="relative flex min-h-[44px] w-full items-center justify-center">
      {!ready && !isPending && (
        <Skeleton aria-hidden="true" className="absolute h-11 w-60 max-w-full rounded-full" />
      )}
      {isPending && (
        <div role="status" className="flex h-11 items-center justify-center gap-2 text-caption font-medium text-ink-muted">
          <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
          <span>جارٍ التحقق من حساب Google…</span>
        </div>
      )}
      <div
        hidden={isPending}
        className={cn(
          'mx-auto w-fit max-w-full overflow-hidden transition-opacity duration-150',
          ready ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        ref={container}
      />
    </div>
  );

  const errorMessage = failed ? 'تعذّر تحميل Google. يمكنك الدخول برقم الهاتف.' : error?.message;

  if (link) {
    return (
      <div className="space-y-3 rounded-tile bg-sunken p-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-subhead font-semibold text-ink">
            <GoogleMark className="size-5 shrink-0" />
            <span>الدخول السريع عبر Google</span>
          </div>
          <p className="text-caption text-ink-muted">
            اربط حساب Google للدخول بضغطة واحدة في المرة القادمة.
          </p>
        </div>
        {buttonSlot}
        <ErrorBanner message={errorMessage} />
      </div>
    );
  }

  if (variant === 'primary') {
    return (
      <div className="space-y-3 rounded-tile bg-surface p-4 shadow-card ring-1 ring-inset ring-line-strong">
        <div className="flex items-center justify-center gap-2 text-subhead font-semibold text-ink">
          <GoogleMark className="size-5 shrink-0" />
          <span>الدخول بحساب Google</span>
        </div>
        {buttonSlot}
        <ErrorBanner message={errorMessage} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        <span className="text-caption text-ink-muted">أو</span>
        <span className="h-px flex-1 bg-line" />
      </div>
      <div className="space-y-2.5 rounded-tile bg-surface p-3.5 shadow-card">
        <div className="flex items-center justify-center gap-2 text-caption font-semibold text-ink">
          <GoogleMark className="size-4 shrink-0" />
          <span>الدخول السريع عبر Google</span>
        </div>
        {buttonSlot}
        <ErrorBanner message={errorMessage} />
      </div>
    </div>
  );
}
