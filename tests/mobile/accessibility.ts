import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export async function checkAccessibility(page: Page) {
  // Wait for enter animations (fades, slides) so colours are measured at their final values.
  // Endless animations, such as a "live" dot, are skipped because they never finish.
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
    .map(animation => animation.finished.catch(() => undefined))));
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(result.violations.flatMap(rule => rule.nodes.map(node =>
    [rule.id, node.target, node.failureSummary]))).toEqual([]);
}

export async function checkReportForm(page: Page, origin: string) {
  await page.route('**/api/listings/lst_seed_dress_merchant', async route => {
    const response = await route.fetch();
    const { listing } = await response.json();
    await route.fulfill({ response, json: {
      listing: { ...listing, noKnownDefects: false, defects: ['stain'] },
    } });
  });
  await page.goto(origin + '/items/lst_seed_dress_merchant');
  await expect(page.getByText('بقع', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'الإبلاغ عن المنتج' }).click();
  await page.getByRole('button', { name: 'اقترح سعراً' }).click();
  await expect(page.getByRole('button', { name: 'إرسال البلاغ' })).toBeVisible();
  await checkAccessibility(page);
  for (const label of ['سبب البلاغ', 'تفاصيل البلاغ', 'قيمة عرضك بالشيكل', 'رسالة للبائع']) {
    await expect(page.getByLabel(label)).toBeVisible();
  }
}

export async function checkSellerForm(page: Page) {
  await expect(page.getByText('بانتظار المراجعة', { exact: true })).toBeVisible();
  const toggle = page.getByRole('button', { name: 'تقديم طلب توثيق محل' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(page.getByRole('button', { name: 'إخفاء النموذج' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByLabel('اسم المحل بالمنصة')).toBeFocused();
  for (const label of ['اسم المحل بالمنصة', 'عنوان / منطقة المحل', 'وصف المحل أو إثبات النشاط']) {
    await expect(page.getByLabel(label)).toBeVisible();
  }
}
