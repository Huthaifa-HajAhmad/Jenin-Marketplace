import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { useEnterAccount } from '@web/components/auth/use-enter-account';
import { useMe } from '@web/lib/use-shell';
import type { fetchMe } from '@web/lib/api';
import { apiFetch, clearInviteToken } from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';

type GoogleIdentity = {
  initialize(options: { client_id: string; callback: (result: { credential: string }) => void }): void;
  renderButton(container: HTMLElement, options: { locale: string; size: string; text: string }): void;
};

declare global {
  interface Window { google?: { accounts: { id: GoogleIdentity } } }
}

let loading: Promise<GoogleIdentity> | undefined;

function loadGoogle() {
  loading ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    const fail = () => {
      script.remove();
      loading = undefined;
      reject();
    };
    script.onload = () => window.google?.accounts?.id ? resolve(window.google.accounts.id) : fail();
    script.onerror = fail;
    document.head.append(script);
  });
  return loading;
}

export function GoogleAccess({ link = false }: { link?: boolean }) {
  const { data } = useMe();
  const qc = useQueryClient();
  const clientId = data?.googleClientId;
  const enterAccount = useEnterAccount();
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const { mutate, error, isPending } = useMutation({
    mutationFn: async (credential: string) => {
      const options = { method: 'POST', body: JSON.stringify({ credential }) };
      if (link) {
        await apiFetch('/api/auth/google/link', options);
        return;
      }
      return apiFetch<Awaited<ReturnType<typeof fetchMe>>>('/api/auth/google', options);
    },
    onSuccess: (account) => {
      if (!account) {
        qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), current =>
          current?.user ? { ...current, user: { ...current.user, googleLinked: true } } : current);
        return;
      }
      clearInviteToken();
      enterAccount(account);
    },
  });

  useEffect(() => {
    const target = container.current;
    if (!target || !clientId) return;
    let active = true;
    void loadGoogle().then((id) => {
      if (!active) return;
      id.initialize({ client_id: clientId, callback: ({ credential }) => { if (active) mutate(credential); } });
      id.renderButton(target, { locale: 'ar', size: 'large', text: 'continue_with' });
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; target.replaceChildren(); };
  }, [clientId, mutate]);

  if (!clientId) return null;
  return (
    <div className="space-y-2 text-center">
      {link && <p>اربط حساب Google للدخول به في المرة القادمة</p>}
      <div hidden={isPending} className="mx-auto w-fit" ref={container} />
      <ErrorBanner message={failed ? 'تعذّر تحميل Google. يمكنك الدخول برقم الهاتف.' : error?.message} />
    </div>
  );
}
