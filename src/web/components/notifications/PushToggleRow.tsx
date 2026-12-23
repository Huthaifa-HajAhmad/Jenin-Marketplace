import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SwitchRow } from '@web/components/ui';
import { fetchPushConfig, subscribePushApi, unsubscribePushApi } from '@web/lib/notification-api';

function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.padEnd(base64Url.length + ((4 - (base64Url.length % 4)) % 4), '=');
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sameApplicationServerKey(existing: PushSubscription, publicKey: string): boolean {
  const rawKey = existing.options?.applicationServerKey;
  if (!rawKey) return true;
  return uint8ArrayToBase64Url(new Uint8Array(rawKey)) === publicKey;
}

function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

async function enableBrowserPush(publicKey: string): Promise<string> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('لم يتم منح إذن الإشعارات في المتصفح.');
  }
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameApplicationServerKey(subscription, publicKey)) {
    await unsubscribePushApi(subscription.endpoint).catch(() => undefined);
    await subscription.unsubscribe().catch(() => undefined);
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(publicKey),
    });
  }
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('تعذّر قراءة بيانات اشتراك الجهاز.');
  }
  await subscribePushApi({
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
  });
  return json.endpoint;
}

async function disableBrowserPush(): Promise<null> {
  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  if (!existing) return null;
  await unsubscribePushApi(existing.endpoint);
  await existing.unsubscribe().catch(() => undefined);
  return null;
}

/** Optional Web Push switch; hidden cleanly when VAPID is unset or browser lacks Push API. */
export function PushToggleRow({ userId }: { userId: string | null }) {
  const qc = useQueryClient();
  const supported = isPushSupported();
  const [browserChecked, setBrowserChecked] = useState(!supported);
  const [browserSub, setBrowserSub] = useState<PushSubscription | null>(null);

  useEffect(() => {
    if (!supported) return;
    let active = true;
    void navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (active) setBrowserSub(sub);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setBrowserChecked(true);
      });
    return () => {
      active = false;
    };
  }, [supported]);

  const browserEndpoint = browserSub?.endpoint;
  const config = useQuery({
    queryKey: ['push-config', userId, browserEndpoint ?? null],
    queryFn: () => fetchPushConfig(browserEndpoint),
    enabled: Boolean(userId) && supported && browserChecked,
  });

  const toggle = useMutation({
    mutationFn: async (next: boolean) => {
      if (next) return enableBrowserPush(config.data!.publicKey!);
      return disableBrowserPush();
    },
    onSuccess: async () => {
      const reg = await navigator.serviceWorker.ready;
      setBrowserSub(await reg.pushManager.getSubscription());
      void qc.invalidateQueries({ queryKey: ['push-config', userId] });
    },
  });

  if (!supported || !config.data?.enabled || !config.data.publicKey) {
    return null;
  }

  const keyMatches = !browserSub || sameApplicationServerKey(browserSub, config.data.publicKey);
  const isChecked = Boolean(browserSub && keyMatches && config.data.isCurrentDeviceSubscribed);

  return (
    <div className="space-y-1">
      <SwitchRow
        label="إشعارات الجهاز الفورية"
        checked={isChecked}
        disabled={toggle.isPending || config.isPending || !browserChecked}
        onChange={(checked) => {
          if (!toggle.isPending) toggle.mutate(checked);
        }}
      />
      {toggle.error && (
        <p role="alert" className="m-0 pb-2 text-caption text-danger">
          {toggle.error.message}
        </p>
      )}
    </div>
  );
}
