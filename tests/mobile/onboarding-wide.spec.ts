import { expect, test, type Page } from '@playwright/test';
import { checkAccessibility } from './accessibility';
import { completeProfile } from './onboarding';
import { cleanupStage, origin, startStage } from './staging';

test.beforeEach(async () => { await startStage(); });
test.afterEach(async () => { await cleanupStage(); });

const SIZES = [
  { name: 'computer', width: 1440, height: 900, sideBySide: true },
  { name: 'large screen', width: 1920, height: 1000, sideBySide: true },
  { name: 'phone on its side', width: 740, height: 360, sideBySide: true },
  { name: 'upright tablet', width: 768, height: 1024, sideBySide: false },
];

/** The picture and the text together must cover the window: next to each other, or one above the other. */
async function expectFillsWindow(page: Page, { width, height, sideBySide }: (typeof SIZES)[number]) {
  const [picture, text] = await Promise.all(['main header', 'main section'].map((part) => page.locator(part).boundingBox()));
  expect(picture!.width).toBeCloseTo(sideBySide ? width / 2 : width, 0);
  expect(text!.width).toBeCloseTo(sideBySide ? width / 2 : width, 0);
  expect(Math.max(picture!.y + picture!.height, text!.y + text!.height)).toBeGreaterThanOrEqual(height - 1);
  if (sideBySide) expect(text!.x).toBeGreaterThan(picture!.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

for (const size of SIZES) {
  test(`onboarding uses the whole window (${size.name})`, async ({ browser }, info) => {
    test.setTimeout(60_000);
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'ar-PS', reducedMotion: 'reduce' });
    const page = await context.newPage();
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), animations: 'disabled' });
    await page.goto(origin + '/auth#invite=sample');
    await expect(page.getByRole('button', { name: 'المتابعة برقم الهاتف' })).toBeInViewport();
    await expect(page.getByText(/وصلنا رابط الدعوة/)).toBeVisible();
    await expectFillsWindow(page, size);
    await shot('intro');
    await checkAccessibility(page);
    await page.getByRole('button', { name: 'كيف يعمل السوق؟' }).click();
    for (let i = 0; i < 4; i++) {
      const next = page.getByRole('button', { name: i === 3 ? 'ابدأ' : 'التالي' });
      await expect(next).toBeInViewport({ ratio: 1 });
      await expectFillsWindow(page, size);
      await shot(`scene-${i + 1}`);
      await next.click();
    }
    await page.getByLabel('رقم هاتفك').fill('0598123477');
    await expectFillsWindow(page, size);
    await checkAccessibility(page);
    await shot('phone');
    await page.getByRole('button', { name: 'متابعة' }).click();
    const code = await page.locator('bdi').filter({ hasText: /^\d{6}$/ }).innerText();
    await shot('code');
    await page.getByLabel('رمز التحقق').fill(code);
    await expect(page.getByRole('heading', { name: 'عرّفنا بك' })).toBeVisible();
    await expectFillsWindow(page, size);
    await shot('profile');
    await completeProfile(page, 'سارة');
    await shot('welcome');
    expect((await page.locator('main header').boundingBox())!.width).toBe(size.width);
    await context.close();
  });
}
