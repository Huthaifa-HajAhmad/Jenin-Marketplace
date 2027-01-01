import { expect, test } from '@playwright/test';
import { account, signIn } from './rehearsal';
import { cleanupStage, origin, startStage } from './staging';

test.beforeEach(async () => { await startStage(); });
test.afterEach(async () => { await cleanupStage(); });

test('the category drawer fits a small phone, restores focus and keeps reset one tap away', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(origin);
  const row = page.getByRole('group', { name: 'التصنيفات', exact: true });
  const trigger = row.getByRole('button', { name: 'التصنيفات', exact: true });
  await expect(row.getByRole('button').first()).toHaveAccessibleName('التصنيفات');
  await expect(row.getByRole('button', { name: 'كل التصنيفات' })).toBeHidden();
  await trigger.click();
  const drawer = page.getByRole('dialog', { name: 'التصنيفات' });
  const options = drawer.locator('button[aria-pressed]');
  await expect(options).toHaveCount(12);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath('drawer.png') });
  const columns = await options.evaluateAll(items => new Set(items.map(item => item.getBoundingClientRect().left)).size);
  expect(columns).toBe(3);
  await options.last().click();
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(row.getByRole('button').last()).toHaveAttribute('aria-pressed', 'true');
  await expect(row.getByRole('button').last()).toBeInViewport({ ratio: 0.95 });
  // The row is now scrolled to its far end, and both controls are still on screen.
  await expect(trigger).toBeInViewport({ ratio: 1 });
  const reset = row.getByRole('button', { name: 'إلغاء التصنيف' });
  await expect(reset).toBeInViewport({ ratio: 1 });
  await reset.click();
  await expect(reset).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(row.getByRole('button', { pressed: true })).toHaveCount(0);
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
  await trigger.click();
  await expect(drawer).toBeVisible();
  expect(await drawer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await options.last().click();
  await expect(drawer).toBeHidden();
});

test('admin queue links leave room for both sticky bars', async ({ browser }) => {
  const page = await account(browser, origin, '+970599000001', 390);
  await page.goto('/admin');
  const bar = page.getByRole('navigation', { name: 'ملخص الطوابير' });
  const link = bar.getByRole('link').first();
  const target = page.locator((await link.getAttribute('href'))!);
  // A short sample queue needs enough space below it for a full anchor jump.
  await page.addStyleTag({ content: 'main { padding-bottom: 100vh; }' });
  await page.evaluate(() => document.fonts.ready);
  await link.click();
  await expect(target).toBeInViewport();
  await expect.poll(async () => {
    const top = await target.evaluate(el => el.getBoundingClientRect().top);
    return top - await bar.evaluate(el => el.getBoundingClientRect().bottom);
  }).toBeGreaterThanOrEqual(0);
  await page.close();
});

test('an admin can preview privately, apply a theme for guests and restore olive', async ({ browser }, info) => {
  const page = await account(browser, origin, '+970599000001', 320);
  await page.goto('/admin?tab=team');
  await page.getByText('معاينة ألوان المتجر').click();
  const sample = page.getByRole('img', { name: /نموذج المتجر/ });
  const color = () => sample.evaluate(el => getComputedStyle(el.firstElementChild!).backgroundColor);
  const olive = await color();
  for (const theme of ['عنّابي', 'نيلي', 'موكا', 'سبج']) {
    await page.getByRole('button', { name: theme }).click();
    await expect(page.getByRole('button', { name: theme })).toHaveAttribute('aria-pressed', 'true');
    expect(await color()).not.toBe(olive);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await sample.screenshot({ path: info.outputPath(theme + '.png') });
  }
  const chosen = await color();
  await page.getByRole('button', { name: 'معاينة المتجر' }).click();
  await expect(page.locator('header').first()).toHaveCSS('background-color', chosen);
  await page.locator('main a[href^="/items/"]').first().click();
  await expect(page.getByRole('button', { name: 'إنهاء المعاينة' })).toBeVisible();
  const guest = await browser.newPage();
  await guest.goto(origin);
  await expect(guest.locator('header').first()).toHaveCSS('background-color', olive);
  await page.getByRole('link', { name: 'إعدادات الألوان' }).click();
  await page.getByText('معاينة ألوان المتجر').click();
  await expect(sample).toBeHidden();
  await page.getByRole('link', { name: 'إعدادات الألوان' }).click();
  await expect(sample).toBeVisible();
  await page.getByRole('button', { name: 'تطبيق على الجميع' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'تم تطبيق' })).toBeVisible();
  // Simulate a slow account request. The first header must already have the saved color.
  await guest.route('**/api/auth/me', route => route.abort());
  await guest.reload();
  await expect(guest.locator('header').first()).toHaveCSS('background-color', chosen);
  await guest.unroute('**/api/auth/me');
  await page.getByRole('button', { name: 'زيتوني' }).click();
  await page.getByRole('button', { name: 'تطبيق على الجميع' }).click();
  await expect(page.getByText('تم تطبيق ألوان المتجر: زيتوني')).toBeVisible();
  await guest.reload();
  await expect(guest.locator('header').first()).toHaveCSS('background-color', olive);
  await guest.close();
  await page.close();
});

test('narrow desktop shows scrollable choices and keyboard users can reach both ends', async ({ browser }, info) => {
  const page = await browser.newPage({ viewport: { width: 518, height: 860 }, hasTouch: false, isMobile: false });
  await page.route('https://**/*', route => route.abort());
  await signIn(page, '+970599000001', origin);
  for (const [path, name] of [['/', 'التصنيفات'], ['/reports', 'تصفية التقارير']] as const) {
    await page.goto(origin + path);
    const row = page.getByRole('group', { name, exact: true });
    await expect(row).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath(name + '.png') });
    expect(await row.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    // Headless Firefox forces even explicitly thin scrollbars to "none".
    const nativeWidth = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.scrollbarWidth = 'thin';
      document.body.append(probe);
      const width = getComputedStyle(probe).scrollbarWidth;
      probe.remove();
      return width;
    });
    if (nativeWidth) await expect(row).toHaveCSS('scrollbar-width', nativeWidth);
    if (await page.evaluate(() => CSS.supports('scrollbar-color: green transparent'))) {
      await expect(row).not.toHaveCSS('scrollbar-color', 'auto');
    }
    const choices = row.getByRole('button');
    await choices.first().focus();
    for (let i = 1; i < await choices.count(); i++) await page.keyboard.press('Tab');
    await expect(choices.last()).toBeFocused();
    await expect(choices.last()).toBeInViewport({ ratio: 0.95 });
    await choices.first().focus();
    await expect(choices.first()).toBeInViewport({ ratio: 0.95 });
  }
  await page.close();
});
