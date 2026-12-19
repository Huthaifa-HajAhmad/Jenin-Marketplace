// Keep account pages and API responses out of offline storage.
globalThis.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(globalThis.fetch(event.request).catch(() => new globalThis.Response(
    `<!doctype html><html lang="ar" dir="rtl">
      <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>سوق جنين</title>
      <style>body{padding:2rem;background:#faf8f4;color:#1b211d;font-family:system-ui}a{color:#295b42}</style>
      <h1>لا يوجد اتصال بالإنترنت</h1><p>تحقق من الاتصال ثم أعد المحاولة.</p>
      <a href="">إعادة المحاولة</a></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  )));
});
