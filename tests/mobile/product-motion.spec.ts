import { expect, test } from '@playwright/test';
import { cleanupStage, origin, startStage } from './staging';

test.beforeEach(async () => { await startStage(); });
test.afterEach(async () => { await cleanupStage(); });

test('a short pull keeps filters open and a longer pull returns focus to the trigger', async ({ page }) => {
  await page.goto(origin);
  const trigger = page.getByRole('button', { name: 'تصفية' });
  await trigger.click();
  const dialog = page.getByRole('dialog');
  const header = dialog.getByRole('heading');
  await header.hover();
  for (const distance of [20, 125]) {
    const rect = (await header.boundingBox())!;
    await page.mouse.move(rect.x + 12, rect.y + 10);
    await page.mouse.down();
    await page.mouse.move(rect.x + 12, rect.y + 10 + distance, { steps: 5 });
    await page.mouse.up();
    if (distance === 20) await expect(dialog).toBeVisible();
  }
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('opening a product without native photo transitions respects reduced motion', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(document, 'startViewTransition', { value: undefined });
    document.addEventListener('animationstart', event => {
      if (event.animationName === 'product-entry') document.body.dataset.entered = 'yes';
    });
  });
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto(origin);
    await page.locator('main a[href^="/items/"]').first().click();
    await expect(page.locator('figure')).toBeVisible();
    if (reducedMotion === 'reduce') await expect(page.locator('body')).not.toHaveAttribute('data-entered');
    else await expect(page.locator('body')).toHaveAttribute('data-entered', 'yes');
  }
});
