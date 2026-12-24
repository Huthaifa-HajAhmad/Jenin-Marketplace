import { expect, test } from '@playwright/test';
import { completeProfile, skipStory } from './onboarding';
import { cleanupStage, origin, startStage } from './staging';

test.beforeEach(async () => { await startStage(); });
test.afterEach(async () => { await cleanupStage(); });

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`onboarding ends with everything in view (motion: ${reducedMotion})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 640 }, locale: 'ar-PS', reducedMotion });
    const page = await context.newPage();
    const running = () => page.evaluate(() => document.getAnimations().filter((motion) => motion instanceof CSSAnimation).length);
    await page.goto(origin + '/auth');
    await skipStory(page);
    await page.getByLabel('رقم هاتفك').fill('0598123477');
    await page.getByRole('button', { name: 'متابعة' }).click();
    const code = await page.locator('bdi').filter({ hasText: /^\d{6}$/ }).innerText();
    await page.getByLabel('رمز التحقق').fill(code);
    await completeProfile(page, 'سارة');
    // Without motion nothing may ever start; with motion everything must come to rest.
    if (reducedMotion === 'reduce') expect(await running()).toBe(0);
    await expect.poll(running).toBe(0);
    const hidden = await page.locator('h1, header svg, header path').evaluateAll(
      (nodes) => nodes.filter((node) => getComputedStyle(node).opacity !== '1').length,
    );
    expect(hidden).toBe(0);
    await context.close();
  });
}
