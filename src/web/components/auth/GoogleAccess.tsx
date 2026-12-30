import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { GoogleLinkedCard, GoogleMark } from '@web/components/auth/GoogleLinkedCard';
import { useEnterAccount } from '@web/components/auth/use-enter-account';
import { Skeleton } from '@web/components/ui/shadcn/skeleton';
import { type fetchMe } from '@web/lib/api';
import { cn } from '@web/lib/cn';
import {
  apiFetch,
  clearInviteToken,
  savePendingGoogleState,
  type PendingGoogleState,
} from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';
import { useMe } from '@web/lib/use-shell';

export { GoogleLinkedCard, GoogleMark };

type GoogleIdentity = {
  initialize(options: { client_id: string; callback: (result: { credential: string }) => void }): void;
  renderButton(
    container: HTMLElement,
    options: { locale: string; size: string; text: string; shape?: string; theme?: string; width?: number },
  ): void;
};

declare global {
  interface Window { google?: { accounts: { id: GoogleIdentity } } }
}

type GoogleAuthResponse =
  | (Awaited<ReturnType<typeof fetchMe>> & { pendingLink?: false })
  | { pendingLink: true; pendingMode?: 'link' | 'signup'; googleLabel: string | null; suggestedName?: string | null; expiresAt: string; confirmationId?: string };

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
          current?.user
            ? { ...current, user: { ...current.user, googleLinked: true, needsPassword: false } }
            : current);
        void qc.invalidateQueries({ queryKey: queryKeys.me() });
        return;
      }
      if ('pendingLink' in account && account.pendingLink) {
        const pending: PendingGoogleState = {
          label: account.googleLabel ?? null,
          suggestedName: account.suggestedName ?? null,
          mode: account.pendingMode ?? 'link',
          expiresAt: account.expiresAt,
          confirmationId: account.confirmationId,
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
    let attachedFrame: HTMLIFrameElement | null = null;
    let observer: MutationObserver | undefined;
    let frameObserver: MutationObserver | undefined;
    let settleTimer: number | undefined;
    let maxSettleTimer: number | undefined;
    let fallbackTimer: number | undefined;
    setReady(false);
    const clearTimers = () => {
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
      if (maxSettleTimer !== undefined) window.clearTimeout(maxSettleTimer);
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
    };
    const reveal = () => {
      frameObserver?.disconnect();
      clearTimers();
      if (active) setReady(true);
    };
    const scheduleSettle = () => {
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(reveal, 220);
    };
    const onFrameLoad = () => {
      if (!active || !attachedFrame) return;
      if (typeof MutationObserver !== 'undefined') {
        frameObserver = new MutationObserver(scheduleSettle);
        frameObserver.observe(attachedFrame, { attributes: true, attributeFilter: ['style', 'width', 'height', 'class'] });
      }
      scheduleSettle();
      maxSettleTimer = window.setTimeout(reveal, 600);
    };
    const attachToFrame = (frame: HTMLIFrameElement) => {
      if (attachedFrame === frame) return;
      if (attachedFrame) attachedFrame.removeEventListener('load', onFrameLoad);
      attachedFrame = frame;
      frame.addEventListener('load', onFrameLoad, { once: true });
    };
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
        gsi.renderButton(target, { locale: 'ar', size: 'large', text: 'continue_with', shape: 'pill', theme: 'outline', width: 280 });
        const frame = target.querySelector('iframe');
        if (frame) {
          attachToFrame(frame);
        } else if (typeof MutationObserver !== 'undefined') {
          observer = new MutationObserver(() => {
            const added = target.querySelector('iframe');
            if (added) {
              observer?.disconnect();
              attachToFrame(added);
            }
          });
          observer.observe(target, { childList: true, subtree: true });
        }
        fallbackTimer = window.setTimeout(reveal, 3000);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      observer?.disconnect();
      frameObserver?.disconnect();
      clearTimers();
      if (attachedFrame) attachedFrame.removeEventListener('load', onFrameLoad);
      if (activeCallback === onCredential) activeCallback = null;
      target.replaceChildren();
    };
  }, [clientId]);

  const isLoadingConfig = data === undefined;
  if (!clientId && (link || !isLoadingConfig)) return null;

  const buttonSlot = !failed && (
    <div className="relative flex min-h-[44px] w-full items-center justify-center">
      {!ready && !isPending && (
        <Skeleton aria-hidden="true" className="absolute h-11 w-[280px] max-w-full rounded-full" />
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
          'mx-auto flex w-[280px] max-w-full justify-center overflow-hidden transition-opacity duration-150',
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
