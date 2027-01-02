import { checkAccessibility, checkReportForm, checkSellerForm } from './accessibility';
import { keyboardSignIn, tabTo } from './keyboard';
import { completeProfile, skipStory } from './onboarding';
import { account, rehearse, signIn } from './rehearsal';
import { test, expect, type Page } from '@playwright/test';
import { startStage, cleanupStage, stopServer, origin, restartAndCheck } from './staging';

test.beforeEach(async () => { await startStage(); });
test.afterEach(async () => { await cleanupStage(); });

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
});

async function checkLayout(page: Page) {
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

for (const width of [360, 390]) {
  test(`Arabic sale search, mixed prices and garment preview at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.goto(origin);
    await expect(page.getByText(/فستان سهرة مطرز/)).toBeVisible();
    await checkLayout(page);
    await page.getByRole('button', { name: 'تصفية' }).click();
    if (width === 360) {
      const sortSelect = page.getByLabel('الترتيب');
      await sortSelect.click();
      await expect(page.getByRole('listbox')).toBeVisible();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expect(sortSelect).not.toBeFocused();

      await sortSelect.click();
      await expect(page.getByRole('listbox')).toBeVisible();
      await page.keyboard.press('Shift+Tab');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expect(sortSelect).not.toBeFocused();

      await sortSelect.click();
      await expect(page.getByRole('listbox')).toBeVisible();
      await page.getByLabel(/أعلى سعر/).click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expect(page.getByLabel(/أعلى سعر/)).toBeFocused();

      await sortSelect.click();
      await expect(page.getByRole('listbox')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expect(sortSelect).toBeFocused();
      await expect(page.getByRole('dialog', { name: 'تصفية' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'تصفية' })).toHaveCount(0);
      await page.getByRole('button', { name: 'تصفية' }).click();
    }
    await page.getByLabel(/أعلى سعر/).fill('٩5');
    await expect(page.getByText(/فستان سهرة مطرز/)).toHaveCount(0);
    await page.getByRole('button', { name: /عرض النتائج/ }).click();
    await page.getByRole('searchbox').fill('سترة');
    await page.getByRole('searchbox').press('Enter');
    const jacket = page.getByRole('link', { name: /جاكيت جينز/ });
    await expect(jacket).toBeVisible();
    await checkLayout(page);
    await jacket.click();
    await expect(page).toHaveURL(/\/items\//);
    // The item must still be open after any page animation has ended.
    await page.waitForTimeout(600);
    await expect(page.getByRole('heading', { level: 1, name: /جاكيت جينز/ })).toBeVisible();
    await page.reload();
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /جاكيت جينز.*₪95/);
    const imageUrl = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(imageUrl).toEqual(expect.stringContaining(origin + '/uploads/'));
    const image = await page.request.get(imageUrl!);
    expect(image.status()).toBe(200);
    expect(image.headers()['content-type']).toMatch(/^image\//);
    expect((await image.body()).length).toBeGreaterThan(0);
    await expect(page.getByText(/بموافقة البائع/)).toBeVisible();
    await checkLayout(page);
  });
}

test('mixed phone and code digits unlock private donation browsing without offline storage', async ({ page }) => {
  await page.goto(origin + '/donations');
  await page.locator('main').getByRole('link', { name: 'سجّل الدخول للمتابعة' }).click();
  await skipStory(page);
  await page.getByLabel('رقم هاتفك').fill('٠59٩88٧٧66');
  await page.getByRole('button', { name: 'متابعة' }).click();
  const code = await page.locator('bdi').filter({ hasText: /^\d{6}$/ }).innerText({ timeout: 5000 });
  await page.getByLabel('رمز التحقق').fill(code.replace(/^\d/, d => '٠١٢٣٤٥٦٧٨٩'[Number(d)]!));
  await completeProfile(page, 'حساب تجريبي');
  await page.getByRole('button', { name: 'الذهاب إلى التبرعات' }).click();
  await expect(page).toHaveURL(/\/donations$/);
  await expect(page.getByText(/عباية سوداء/).first()).toBeVisible();
  await checkLayout(page);
  const preview = await page.request.get(origin + '/items/lst_seed_abaya_donation', { headers: { Accept: 'text/html' } });
  expect(await preview.text()).not.toContain('og:image');
  const photo = await page.getByRole('img', { name: /عباية سوداء/ }).first().getAttribute('src');
  expect(photo).toContain('/uploads/');
  const urls = ['/api/auth/me', '/api/donations/mine', photo!];
  const reachable = () => page.evaluate(paths => Promise.all(paths.map(path =>
    fetch(path).then(response => response.ok, () => false))), urls);
  expect(await reachable()).toEqual([true, true, true]);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // Really stops the server: the simulated offline switch can miss a service worker that is not running.
  await stopServer();
  await page.goto(origin + '/donations');
  await expect(page.getByText(/لا يوجد اتصال/)).toBeVisible();
  expect(await reachable()).toEqual([false, false, false]);
  const cached = await page.evaluate(async () => {
    const stores = await Promise.all((await caches.keys()).map(key => caches.open(key)));
    return (await Promise.all(stores.map(store => store.keys()))).flat().map(req => req.url);
  });
  expect(cached.filter(url => /\/(api|uploads|donations)\b/.test(url))).toEqual([]);
});

test('Arabic app manifest and offline fallback', async ({ page, context, browserName }) => {
  await page.goto(origin);
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  if (browserName === 'chromium') {
    const cdp = await context.newCDPSession(page);
    expect((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);
  }
  // Really stops the server: the simulated offline switch can miss a service worker that is not running.
  await stopServer();
  await page.goto(origin + '/notifications');
  await expect(page.getByText(/لا يوجد اتصال/)).toBeVisible();
  await checkLayout(page);
});

test.describe('desktop browser', () => {
  test.use({ isMobile: false, hasTouch: false });
  test('tablet navigation fits guest and staff windows with desktop scrollbars', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto(origin);
    await page.addStyleTag({ content: 'html { scrollbar-gutter: stable; }' });
    await expect(page.getByText('فستان سهرة مطرز', { exact: false }).first()).toBeVisible();
    await checkLayout(page);
    await expect(page.locator('header nav')).toBeHidden();
    await signIn(page, '+970599000001', origin);
    await page.goto(origin + '/auth');
    await page.reload();
    await page.addStyleTag({ content: 'html { scrollbar-gutter: stable; }' });
    await expect(page.getByRole('navigation', { name: 'خدمات حسابي' }).locator('a[href="/reports"]')).toBeVisible();
    await checkLayout(page);
    await expect(page.locator('header nav')).toBeHidden();
  });
});

test('Arabic account deletion requires confirmation and signs out', async ({ browser }) => {
  const page = await account(browser, origin, '+970599777211', 320);
  try {
    await page.goto('/auth');
    await page.getByText('الأمان وإعدادات الحساب').click();
    const remove = page.getByRole('button', { name: 'حذف الحساب نهائياً' });
    await remove.click();
    await page.getByRole('button', { name: 'إلغاء الحذف' }).click();
    await expect(remove).toBeVisible();
    await remove.click();
    await page.getByRole('button', { name: 'تأكيد حذف الحساب' }).click();
    await expect(page.getByRole('heading', { name: 'حسابك موثّق وجاهز' })).toHaveCount(0);
    expect(await (await page.request.get('/api/auth/me')).json()).toEqual({ user: null, theme: 'olive' });
  } finally {
    await page.context().close();
  }
});

test('mobile audit of signed-in Arabic screens', async ({ browser }, info) => {
  test.setTimeout(120000);
  const page = await account(browser, origin, '+970599000001', 320);
  try {
    for (const width of [320, 390, 518, 768]) {
      await page.setViewportSize({ width, height: 780 });
      for (const [route, content] of [
        ['/', 'فستان سهرة مطرز'], ['/items/lst_seed_dress_merchant', 'أضف إلى السلة'],
        ['/my-listings', 'إعلاناتي'], ['/statement', 'كشف الحساب'],
        ['/favorites', 'عمليات البحث المحفوظة'], ['/orders', 'طلباتي'], ['/messages', 'الرسائل'],
        ['/auth', 'حسابك موثّق وجاهز'], ['/sell', 'إضافة قطعة جديدة'], ['/reports', 'تقارير التشغيل'],
        ['/disputes', 'الإرجاع والشكاوى'], ['/reviews', 'التقييمات'],
        ['/notifications', 'الإشعارات'], ['/cart', 'سلة المشتريات'], ['/admin', 'الإعلانات'], ['/admin?tab=finance', 'التسويات الأسبوعية'], ['/admin?tab=team', 'إعدادات المحل والفريق'], ['/donations', 'عباية سوداء'],
      ] as const) {
        await page.goto(route);
        await expect(page.locator('html')).toHaveAttribute('lang', /^ar/);
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        await expect(page.locator('main').getByText(content).filter({ visible: true }).first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        if (route === '/') {
          const card = page.locator('main a[href^="/items/"]').first();
          await expect.soft(card).toBeInViewport({ ratio: 0.25, timeout: 800 });
          await expect(page.getByRole('tab', { name: 'محلات' })).toBeVisible();
          const clipped = await page.getByRole('tab').evaluateAll(tabs => tabs.filter(t => t.scrollWidth > t.clientWidth + 1).map(t => t.textContent));
          expect.soft(clipped, `tab text overflowing at ${width}px`).toEqual([]);
          // The favourite heart and the photo label must never cover each other.
          const overlaps = await page.locator('main [data-slot="photo-chip"]').evaluateAll(chips => chips.filter(chip => {
            const heart = chip.closest('a')?.parentElement?.querySelector('button[aria-pressed]');
            const [a, b] = [chip.getBoundingClientRect(), heart?.getBoundingClientRect()];
            return b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          }).length);
          expect.soft(overlaps, `heart over photo label at ${width}px`).toBe(0);
        }
        if (route.startsWith('/items')) {
          await expect.soft(page.getByRole('heading', { name: /فستان سهرة/ })).toBeInViewport({ timeout: 800 });
          await expect.soft(page.getByText('₪170', { exact: true }).first()).toBeInViewport({ timeout: 800 });
        }
        const file = (route.slice(1) || 'home').replace(/[/?=&]/g, '-') + '-' + width + '.png';
        await page.screenshot({ path: info.outputPath(file) });
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), file).toBeLessThanOrEqual(width);
        const small = await page.locator('header a:visible, nav a:visible, main a:visible, main button:visible, main select:visible, main input:visible').evaluateAll(nodes =>
          nodes.map(n => {
            // The hidden select stores the value. Its visible button is the tap target.
            if (n.matches('select[aria-hidden="true"]') && getComputedStyle(n).pointerEvents === 'none') {
              return n.parentElement?.querySelector('button[role="combobox"]') ?? n;
            }
            return n.matches('[type="checkbox"],[type="radio"],[type="file"]') ? n.closest('label') ?? n : n;
          })
            .filter(n => n.getBoundingClientRect().height < 44 || n.getBoundingClientRect().width < 44)
            .map(n => n.textContent?.trim().slice(0, 32)));
        expect.soft(small, file).toEqual([]);
        if (route.startsWith('/items')) {
          await page.getByRole('link', { name: 'القياسات والحالة' }).click();
          await expect(page.locator('#measurements')).toBeInViewport();
          // The main action stays reachable after scrolling to the end of the item.
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await expect(page.getByRole('button', { name: 'أضف إلى السلة' })).toBeInViewport();
        }
      }
      await page.locator('main').getByRole('link', { name: 'حسابي' }).click();
      await expect(page).toHaveURL(/auth$/);
      const statement = page.locator('main nav').getByRole('link', { name: 'كشف الحساب' });
      await expect.soft(statement).toBeVisible();
      await statement.click();
      await expect(page).toHaveURL(/statement$/);
      await checkLayout(page);
    }
  } finally { await page.close(); }
});

test('Arabic keyboard sign-in announces errors and follows verification steps', async ({ page }) => {
  await page.goto(origin + '/auth');
  await keyboardSignIn(page);
});

test('keyboard shortcut skips navigation at phone and desktop widths', async ({ page }) => {
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(origin + '/');
    const skip = page.getByRole('link', { name: 'انتقل إلى محتوى الصفحة' });
    await expect(skip).toBeAttached();
    await page.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.locator('#page-content :focus')).toHaveCount(1);
  }
});

test('opening a checkout link keeps the skip link first and announces submission errors', async ({ page }) => {
  await signIn(page, '+970599000001', origin);
  await page.goto(origin + '/');
  const hold = await page.evaluate(async () => {
    const itemRes = await fetch('/api/listings/lst_seed_jacket_personal_of_merchant');
    const item = (await itemRes.json()) as { listing: { id: string; variants: Array<{ id: string }> } };
    const variantId = item.listing.variants[0]!.id;
    await fetch('/api/cart/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ listingId: item.listing.id, variantId, quantity: 1 }),
    });
    const startRes = await fetch('/api/checkout/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
    });
    const started = (await startRes.json()) as { checkoutSessionId: string; expiresAt: string };
    window.sessionStorage.clear();
    return started;
  });
  await page.goto(origin + '/cart?session=' + encodeURIComponent(hold.checkoutSessionId) + '&expiresAt=' + encodeURIComponent(hold.expiresAt));
  const submit = page.getByRole('button', { name: /تأكيد وإرسال الطلبات/ });
  await expect(submit).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'انتقل إلى محتوى الصفحة' })).toBeFocused();
  await page.keyboard.press('Enter');
  await tabTo(page, submit);
  await page.evaluate(async (id) => {
    await fetch('/api/checkout/' + encodeURIComponent(id) + '/cancel', { method: 'POST' });
  }, hold.checkoutSessionId);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(/\p{Script=Arabic}/u);
  await checkAccessibility(page);
});

test('skip link works while the donations page loads', async ({ page }) => {
  let resume!: () => void;
  const paused = new Promise<void>(resolve => { resume = resolve; });
  await page.route('**/DonationsPage*.js', async route => {
    await paused;
    await route.continue();
  });
  await page.goto(origin + '/donations', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('جارٍ التحميل…')).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('#page-content')).toBeFocused();
  resume();
  await expect(page.locator('#page-content').getByRole('link', { name: 'سجّل الدخول للمتابعة' })).toBeVisible();
});

test.describe('simulated API responses', () => {
  test.use({ serviceWorkers: 'block' });

  test('Arabic accessibility for buyer with disclosed defects and report form', async ({ page }) => {
    await signIn(page, '+970599777444', origin);
    await checkReportForm(page, origin);
  });

  test('cart announces reservation and removal errors and focuses successful removal', async ({ page }) => {
    await signIn(page, '+970599000001', origin);
    await page.goto(origin + '/items/lst_seed_dress_merchant');
    const added = page.waitForResponse(r => r.url().endsWith('/cart/items'));
    await page.getByRole('button', { name: /أضف إلى السلة/ }).click();
    expect((await added).ok()).toBe(true);
    await page.goto(origin + '/cart');
    await page.route('**/api/checkout/start', route =>
      route.fulfill({ status: 409, json: { error: 'تعذّر الحجز' } }));
    await page.getByRole('button', { name: /حجز القطع لمدة/ }).click();
    await expect(page.getByRole('alert')).toContainText('تعذّر الحجز');
    await page.route('**/api/cart/items/*', route =>
      route.fulfill({ status: 409, json: { error: 'تعذّرت الإزالة' } }), { times: 1 });
    const remove = page.getByRole('button', { name: /إزالة من السلة/ });
    await tabTo(page, remove);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert').filter({ hasText: 'تعذّرت الإزالة' })).toBeVisible();
    await remove.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: /تمت إزالة/ })).toBeFocused();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});

for (const [role, phone, route, content] of [
  ['individual seller', '+972521234567', '/my-listings', 'معطف شتوي صوف'],
  ['seller', '+970599111222', '/my-listings', 'فستان سهرة مطرز'],
  ['staff', '+970599000001', '/admin', 'معطف شتوي صوف'],
] as const) {
  test(`Arabic accessibility for ${role}`, async ({ page }) => {
    await signIn(page, phone, origin);
    await page.goto(origin + route);
    await expect(page.getByText(content, { exact: false }).first()).toBeVisible();
    if (role === 'individual seller') await checkSellerForm(page);
    await checkAccessibility(page);
  });
}

test('four accounts rehearse sales, refund, inspection and private handover', async ({ browser }) => {
  test.setTimeout(60000);
  await rehearse(browser, origin);
  await restartAndCheck(browser);
});
