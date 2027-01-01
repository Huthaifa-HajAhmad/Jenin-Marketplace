// Keep account pages and API responses out of offline storage.
const WAKEUP_HTML = `<!doctype html><html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="refresh" content="4">
  <title>سوق جنين للملابس</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;padding:2rem;background:#fffcf6;color:#212820;font-family:system-ui,-apple-system,sans-serif;text-align:center}
    main{max-width:26rem;background:#fff;padding:2rem;border-radius:24px;box-shadow:0 8px 24px rgba(20,20,20,.08)}
    h1{margin:0 0 .75rem;font-size:1.25rem;color:#212820}
    p{margin:0 0 1.25rem;color:#52574e;line-height:1.6}
    a{display:inline-block;padding:.65rem 1.25rem;border-radius:999px;background:#193f33;color:#fff;text-decoration:none;font-weight:600}
  </style>
</head>
<body>
  <main>
    <h1>الخادم يستيقظ الآن…</h1>
    <p>سيتم تحديث الصفحة تلقائياً خلال ثوانٍ.</p>
    <a href="">تحديث الآن</a>
  </main>
</body>
</html>`;

const OFFLINE_HTML = `<!doctype html><html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>سوق جنين للملابس</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;padding:2rem;background:#fffcf6;color:#212820;font-family:system-ui,-apple-system,sans-serif;text-align:center}
    main{max-width:26rem;background:#fff;padding:2rem;border-radius:24px;box-shadow:0 8px 24px rgba(20,20,20,.08)}
    h1{margin:0 0 .75rem;font-size:1.25rem;color:#212820}
    p{margin:0 0 1.25rem;color:#52574e;line-height:1.6}
    a{display:inline-block;padding:.65rem 1.25rem;border-radius:999px;background:#193f33;color:#fff;text-decoration:none;font-weight:600}
  </style>
</head>
<body>
  <main>
    <h1>لا يوجد اتصال بالإنترنت</h1>
    <p>تحقق من الاتصال ثم أعد المحاولة.</p>
    <a href="">إعادة المحاولة</a>
  </main>
</body>
</html>`;

// Take control immediately; this worker stores no offline assets or API data.
globalThis.addEventListener('install', event => {
  event.waitUntil(globalThis.skipWaiting());
});

globalThis.addEventListener('activate', event => {
  event.waitUntil(globalThis.clients.claim());
});

globalThis.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate') return;
  event.respondWith(
    globalThis.fetch(event.request)
      .then(response => {
        if (response.status === 502 || response.status === 503 || response.status === 504) {
          return new globalThis.Response(WAKEUP_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
          });
        }
        return response;
      })
      .catch(() => new globalThis.Response(OFFLINE_HTML, {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      })),
  );
});

function safeAppPath(raw) {
  try {
    const parsed = new globalThis.URL(String(raw || ''), globalThis.location.origin);
    if (parsed.origin === globalThis.location.origin) {
      return parsed.pathname + parsed.search + parsed.hash;
    }
  } catch {
    // Fall back to notifications inbox for malformed URLs.
  }
  return '/notifications';
}

globalThis.addEventListener('push', event => {
  let payload = {
    title: 'سوق جنين للملابس',
    body: 'لديك تحديث جديد في سوق جنين',
    url: '/notifications',
    tag: 'jenin-update',
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title ? parsed.title : payload.title,
          body: typeof parsed.body === 'string' && parsed.body ? parsed.body : payload.body,
          url: typeof parsed.url === 'string' ? safeAppPath(parsed.url) : payload.url,
          tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : payload.tag,
        };
      }
    } catch {
      // Keep privacy-safe fallback copy when push payload cannot be parsed.
    }
  }
  event.waitUntil(
    globalThis.registration.showNotification(payload.title, {
      body: payload.body,
      dir: 'rtl',
      lang: 'ar',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: payload.tag,
      data: { url: payload.url, notificationId: payload.tag },
    }),
  );
});

globalThis.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data && typeof event.notification.data === 'object' ? event.notification.data : {};
  const rawUrl = typeof data.url === 'string' ? data.url : '/notifications';
  let targetPath = safeAppPath(rawUrl);
  if (typeof data.notificationId === 'string' && data.notificationId.startsWith('ntf_')) {
    const parsed = new globalThis.URL(targetPath, globalThis.location.origin);
    parsed.searchParams.set('notifRead', data.notificationId);
    targetPath = parsed.pathname + parsed.search + parsed.hash;
  }
  event.waitUntil(
    globalThis.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if ('focus' in client && new globalThis.URL(client.url).origin === globalThis.location.origin) {
          return client.navigate(targetPath).then(() => client.focus()).catch(() => client.focus());
        }
      }
      return globalThis.clients.openWindow(targetPath);
    }),
  );
});
