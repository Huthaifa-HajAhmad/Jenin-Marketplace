import { expect, test } from '@playwright/test';
import { checkAccessibility } from './accessibility';
import { cleanupStage, origin, startStage } from './staging';

test.beforeEach(async () => { await startStage(); });
test.afterEach(async () => { await cleanupStage(); });

const TITLES = ['أم محمد تبيع', 'أبو خليل يخفّض', 'سلمى تستلم', 'دانا تتبرع'];

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`every scene of the story comes to rest, complete and readable (motion: ${reducedMotion})`, async ({ browser }, info) => {
    test.setTimeout(60_000);
    const context = await browser.newContext({ viewport: { width: 360, height: 640 }, locale: 'ar-PS', reducedMotion });
    const page = await context.newPage();
    const running = () => page.evaluate(() => document.getAnimations().filter((motion) => motion instanceof CSSAnimation).length);
    await page.goto(origin + '/auth');
    await expect(page.getByRole('button', { name: 'المتابعة برقم الهاتف' })).toBeInViewport();
    await checkAccessibility(page);
    await page.getByRole('button', { name: 'كيف يعمل السوق؟' }).click();
    for (const [i, title] of TITLES.entries()) {
      await expect(page.getByRole('heading', { name: title })).toBeFocused();
      if (reducedMotion === 'reduce') expect(await running()).toBe(0);
      await expect.poll(running, { timeout: 8_000 }).toBe(0);
      await checkAccessibility(page);
      const next = page.getByRole('button', { name: i === 3 ? 'ابدأ' : 'التالي' });
      await expect(next).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath(`scene-${i + 1}.png`) });
      await next.click();
    }
    await expect(page.getByLabel('رقم هاتفك')).toBeVisible();
    await page.screenshot({ path: info.outputPath('phone.png'), animations: 'disabled' });
    await page.reload();
    await expect(page.getByLabel('رقم هاتفك')).toBeVisible();
    await context.close();
  });
}

test('the story fits a very small phone and 200% text size', async ({ browser }, info) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, locale: 'ar-PS', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(origin + '/auth');
  await expect(page.getByRole('button', { name: 'المتابعة برقم الهاتف' })).toBeInViewport();
  await checkAccessibility(page);
  await page.getByRole('button', { name: 'كيف يعمل السوق؟' }).click();
  await expect(page.getByRole('button', { name: 'التالي' })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('small.png') });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
  for (let i = 0; i < 4; i++) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    // The progress line stays under the picture, also when it grows with the text.
    const [picture, hem] = await Promise.all([page.locator('header > svg[role=img]').first().boundingBox(), page.getByRole('img', { name: /^الخطوة/ }).boundingBox()]);
    expect(picture!.y + picture!.height).toBeLessThanOrEqual(hem!.y + 1);
    await page.screenshot({ path: info.outputPath(`large-${i + 1}.png`), fullPage: true, animations: 'disabled' });
    await page.getByRole('button', { name: i === 3 ? 'ابدأ' : 'التالي' }).click();
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await context.close();
});
