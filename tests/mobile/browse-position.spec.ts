import { expect, test } from '@playwright/test';
import { account } from './rehearsal';
import { cleanupStage, origin, startStage } from './staging';

test.beforeEach(async () => { await startStage(); });
test.afterEach(async () => { await cleanupStage(); });

test('an item opens at its top, and Back returns to the same place in the list', async ({ browser }) => {
  const page = await account(browser, origin, '+970599777444', 360);
  // A short screen, so the few sample items are enough to scroll.
  await page.setViewportSize({ width: 360, height: 480 });
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
  await page.goto('/');
  const last = page.locator('main a[href^="/items/"]').last();
  // A trial click does everything except press: it scrolls the card to where the real click will find it.
  await last.click({ trial: true });
  const left = await scrollY();
  expect(left).toBeGreaterThan(200);
  await last.click();
  await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
  await expect.poll(scrollY).toBe(0);
  await page.goBack();
  // Browsers may round a part of a pixel.
  await expect.poll(async () => Math.abs(await scrollY() - left)).toBeLessThanOrEqual(1);
  await page.close();
});

test('the category row reaches the screen edge, and the added-to-cart answer is on screen', async ({ browser }) => {
  const page = await account(browser, origin, '+970599777444', 360);
  await page.goto('/');
  const row = await page.getByRole('group', { name: 'التصنيفات' }).boundingBox();
  expect([row!.x, row!.width]).toEqual([0, 360]);
  await page.goto('/items/lst_seed_jacket_personal_of_merchant');
  await page.getByRole('button', { name: /أضف إلى السلة/ }).click();
  await expect(page.getByRole('link', { name: 'عرض السلة' })).toBeInViewport({ ratio: 1 });
  await page.close();
});

test('Back from the plain list returns to the same place in the filtered list', async ({ browser }) => {
  const page = await account(browser, origin, '+970599777444', 360);
  await page.setViewportSize({ width: 360, height: 300 });
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
  await page.goto('/?category=jackets');
  await page.locator('main a[href^="/items/"]').first().waitFor();
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect.poll(scrollY).toBe(300);
  await page.locator('header').getByRole('link', { name: 'سوق جنين' }).click();
  // The plain list is on screen, not only in the address.
  await expect(page.getByRole('button', { name: 'كل التصنيفات' })).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.scrollTo(0, 40));
  await expect.poll(scrollY).toBe(40);
  await page.goBack();
  await expect.poll(scrollY).toBe(300);
  await page.close();
});
