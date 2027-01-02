import { expect, test, type Locator, type Page } from '@playwright/test';
import { checkAccessibility } from './accessibility';
import { signIn } from './rehearsal';
import { cleanupStage, origin, startStage } from './staging';

test.beforeEach(async () => { await startStage(); });
test.afterEach(async () => { await cleanupStage(); });

/** True when nothing, such as the header or the bottom bars, covers the top, middle or bottom of the control. */
const isUncovered = (control: Locator) => control.evaluate((el) => {
  const box = el.getBoundingClientRect();
  return [box.top + 2, box.top + box.height / 2, box.bottom - 2].every((y) =>
    el.contains(document.elementFromPoint(box.left + box.width / 2, y)));
});

async function addPhotos(page: Page, count: number) {
  await page.locator('input[type=file]').setInputFiles(Array.from({ length: count }, () => 'public/icon-512.png'));
  await expect(page.getByRole('img', { name: `صورة القطعة ${count}` })).toBeVisible({ timeout: 15_000 });
}

test('a seller on a small phone sees every error and publishes an item', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await signIn(page, '+970599123321', origin);
  await page.goto(origin + '/sell');
  await addPhotos(page, 2);

  const boxes = await page.locator('main li').evaluateAll((rows) => rows.flatMap((row) =>
    [...row.querySelectorAll('img, button')].map((el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, r: b.right, b: b.bottom }; })));
  const overlaps = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.x < b.r - 0.5 && b.x < a.r - 0.5 && a.y < b.b - 0.5 && b.y < a.b - 0.5));
  expect(boxes).toHaveLength(8);
  expect(overlaps).toEqual([]);

  const payout = page.getByRole('complementary', { name: 'ملخص أرباحك' });
  await expect(payout).toBeHidden();
  const publish = page.getByRole('button', { name: 'نشر القطعة' });
  await publish.click();
  await expect(page.getByLabel('التصنيف')).toBeFocused();
  await expect.poll(() => isUncovered(page.getByLabel('التصنيف'))).toBe(true);
  await checkAccessibility(page);

  await page.getByLabel('التصنيف').click();
  await page.getByRole('option', { name: 'جاكيتات ومعاطف' }).click();
  await page.getByLabel('الحالة').click();
  await page.getByRole('option', { name: 'جيد', exact: true }).click();
  await publish.click();
  const title = page.getByLabel('عنوان القطعة');
  await expect(title).toBeFocused();
  await expect.poll(() => isUncovered(title)).toBe(true);

  await title.fill('جاكيت صوف شتوي');
  await page.getByLabel('الوصف').fill('جاكيت صوف دافئ بحالة جيدة');
  await page.getByLabel('اللون').fill('أسود');
  await page.getByLabel('المقاس', { exact: true }).fill('M');
  await page.getByLabel('عرض الصدر (مفرود)').fill('٥٢');
  await page.getByLabel('الطول الكلي').fill('70');
  await page.getByLabel(/سعر البيع/).fill('80');
  await expect(payout).toBeVisible();
  await publish.click();
  await expect(page.getByRole('button', { name: 'لا توجد عيوب' })).toBeFocused();
  await page.getByRole('button', { name: 'لا توجد عيوب' }).click();

  await page.locator('nav').getByRole('link', { name: 'تصفح' }).click();
  await page.locator('nav').getByRole('link', { name: 'أضف', exact: true }).click();
  await expect(title).toHaveValue('جاكيت صوف شتوي');
  await publish.click();
  await expect(page).toHaveURL(/\/my-listings\?listingId=lst_/);
  await expect(page.getByText('جاكيت صوف شتوي')).toBeVisible();
});
