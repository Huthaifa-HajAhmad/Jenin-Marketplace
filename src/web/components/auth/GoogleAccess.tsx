import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { GoogleLinkedCard, GoogleMark } from '@web/components/auth/GoogleLinkedCard';
import { useEnterAccount } from '@web/components/auth/use-enter-account';
import { Button } from '@web/components/ui';
import { type fetchMe } from '@web/lib/api';
import { cn } from '@web/lib/cn';
import {
  apiFetch,
  clearInviteToken,
  readGoogleAuthHint,
  savePendingGoogleState,
  type PendingGoogleState,
} from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';
import { useMe } from '@web/lib/use-shell';

export { GoogleLinkedCard, GoogleMark };

interface TokenResponse {
  access_token?: string;
  error?: string;
}

interface TokenClient {
  requestAccessToken(overrideConfig?: { prompt?: string }): void;
}

interface GoogleOAuth2 {
  initTokenClient(options: {
    client_id: string;
    scope: string;
    callback: (response: TokenResponse) => void;
    error_callback?: (error: { type?: string }) => void;
  }): TokenClient;
}

declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } };
  }
}

type GoogleAuthResponse =
  | (Awaited<ReturnType<typeof fetchMe>> & { pendingLink?: false })
  | {
      pendingLink: true;
      pendingMode?: 'link' | 'signup';
      googleLabel: string | null;
      suggestedName?: string | null;
      expiresAt: string;
      confirmationId?: string;
    };

const GSI_SRC = 'https://accounts.google.com/gsi/client';
const POPUP_BLOCKED_AR =
  'حظر المتصفح نافذة Google المنبثقة. اسمح بالنوافذ المنبثقة لهذا الموقع أو أعد المحاولة.';
const GOOGLE_AUTH_FAILED_AR = 'تعذّر إكمال الدخول عبر Google. حاول مرة أخرى.';
const GOOGLE_LOAD_FAILED_AR = 'تعذّر تحميل Google. يمكنك الدخول برقم الهاتف.';

let scriptPromise: Promise<GoogleOAuth2> | undefined;

function loadGoogleOAuth2(): Promise<GoogleOAuth2> {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve(window.google.accounts.oauth2);
  }
  if (scriptPromise && !document.querySelector(`script[src="${GSI_SRC}"]`)) {
    scriptPromise = undefined;
  }
  scriptPromise ??= new Promise<GoogleOAuth2>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GSI_SRC;
    script.async = true;
    const fail = () => {
      script.remove();
      scriptPromise = undefined;
      reject(new Error('GSI_LOAD_FAILED'));
    };
    script.onload = () => (window.google?.accounts?.oauth2 ? resolve(window.google.accounts.oauth2) : fail());
    script.onerror = fail;
    document.head.append(script);
  });
  return scriptPromise;
}

/** Native IBM Plex Sans Arabic Google button backed by GIS OAuth2 token client (no iframe flicker). */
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
  const tokenClientRef = useRef<{ clientId: string; client: TokenClient } | null>(null);
  const [isOpening, setIsOpening] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const { mutate, error, isPending, reset } = useMutation({
    mutationFn: async (accessToken: string): Promise<GoogleAuthResponse | undefined> => {
      const options = { method: 'POST', body: JSON.stringify({ accessToken }) };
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
    onSettled: () => setIsOpening(false),
  });

  const mutateRef = useRef(mutate);
  useEffect(() => {
    mutateRef.current = mutate;
  }, [mutate]);

  const shouldPreload = Boolean(clientId || (!link && data === undefined && readGoogleAuthHint() === true));
  useEffect(() => {
    if (!shouldPreload) return;
    let active = true;
    void loadGoogleOAuth2().catch(() => {
      if (active) setLocalError(GOOGLE_LOAD_FAILED_AR);
    });
    return () => {
      active = false;
    };
  }, [shouldPreload]);

  const isLoadingConfig = data === undefined;
  if (!clientId && (link || !isLoadingConfig)) return null;

  const ensureClient = (oauth2: GoogleOAuth2, activeClientId: string): TokenClient => {
    if (tokenClientRef.current?.clientId === activeClientId) {
      return tokenClientRef.current.client;
    }
    const client = oauth2.initTokenClient({
      client_id: activeClientId,
      scope: 'openid email profile',
      callback: (response) => {
        if (response.access_token) {
          mutateRef.current(response.access_token);
          return;
        }
        setIsOpening(false);
        if (response.error) setLocalError(GOOGLE_AUTH_FAILED_AR);
      },
      error_callback: (err) => {
        setIsOpening(false);
        if (err?.type === 'popup_closed') return;
        setLocalError(err?.type === 'popup_failed_to_open' ? POPUP_BLOCKED_AR : GOOGLE_AUTH_FAILED_AR);
      },
    });
    tokenClientRef.current = { clientId: activeClientId, client };
    return client;
  };

  const handleClick = () => {
    if (!clientId || isPending || isOpening) return;
    reset();
    setLocalError(null);
    setIsOpening(true);
    const readyOAuth2 = window.google?.accounts?.oauth2;
    if (readyOAuth2) {
      // Trigger popup synchronously within the tap/click gesture to avoid mobile popup blockers.
      ensureClient(readyOAuth2, clientId).requestAccessToken();
      return;
    }
    void loadGoogleOAuth2()
      .then((oauth2) => {
        ensureClient(oauth2, clientId).requestAccessToken();
      })
      .catch(() => {
        setIsOpening(false);
        setLocalError(GOOGLE_LOAD_FAILED_AR);
      });
  };

  const busy = isPending || isOpening;
  const errorMessage = localError ?? error?.message;
  const idleLabel = link
    ? 'ربط حساب Google'
    : variant === 'primary'
      ? 'الدخول بحساب Google'
      : 'الدخول السريع عبر Google';

  const triggerButton = (extraClassName?: string) => (
    <Button
      variant="secondary"
      disabled={busy || !clientId}
      onClick={handleClick}
      fullWidthOnMobile={link}
      className={cn(
        !link && 'h-12 w-full text-subhead font-semibold',
        variant === 'primary' && !link && 'shadow-card',
        extraClassName,
      )}
    >
      {busy ? (
        <>
          <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
          <span>جارٍ التحقق من حساب Google…</span>
        </>
      ) : (
        <>
          <GoogleMark className={link ? 'size-4 shrink-0' : 'size-5 shrink-0'} />
          <span>{idleLabel}</span>
        </>
      )}
    </Button>
  );

  if (link) {
    return (
      <div className="space-y-related rounded-tile bg-sunken p-tile-pad">
        <div className="space-y-tight">
          <div className="flex items-center gap-related text-subhead font-semibold text-ink">
            <GoogleMark className="size-5 shrink-0" />
            <span>الدخول السريع عبر Google</span>
          </div>
          <p className="text-caption text-ink-muted">
            اربط حساب Google للدخول بضغطة واحدة في المرة القادمة.
          </p>
        </div>
        {triggerButton()}
        <ErrorBanner message={errorMessage} />
      </div>
    );
  }

  if (variant === 'primary') {
    return (
      <div className="space-y-related">
        {triggerButton()}
        <ErrorBanner message={errorMessage} />
      </div>
    );
  }

  return (
    <div className="space-y-group">
      <div className="flex items-center gap-group" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        <span className="text-caption text-ink-muted">أو</span>
        <span className="h-px flex-1 bg-line" />
      </div>
      {triggerButton()}
      <ErrorBanner message={errorMessage} />
    </div>
  );
}
