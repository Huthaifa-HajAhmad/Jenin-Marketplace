import { expect, test, type Page } from '@playwright/test';
import { account } from './rehearsal';
import { cleanupStage, origin, startStage } from './staging';

test.beforeEach(async () => { await startStage(); });
test.afterEach(async () => { await cleanupStage(); });

async function order(buyer: Page, item: string, isDelivery: boolean) {
  await buyer.goto(`/items/lst_seed_${item}`);
  await buyer.getByRole('button', { name: /أضف إلى السلة/ }).click();
  await buyer.getByRole('link', { name: 'السلة', exact: true }).click();
  await buyer.getByRole('radio', { name: isDelivery ? /توصيل مباشر/ : /استلام مجاني/ }).check();
  await buyer.getByRole('button', { name: /حجز القطع لمدة/ }).click();
  if (isDelivery) await buyer.getByLabel('الشارع وأقرب معلم').fill('شارع المدرسة، بجانب المسجد');
  await buyer.getByRole('button', { name: /تأكيد وإرسال الطلبات/ }).click();
  await expect(buyer.getByRole('status').filter({ hasText: /طلب بنجاح/ })).toBeFocused();
}

test('staff end an unpaid order, and follow courier money until it reaches the shop', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const shot = (page: Page, name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true, animations: 'disabled' });
  const admin = await account(browser, origin, '+970599000001');
  const buyer = await account(browser, origin, '+970599444444');

  // The shop already holds this item, so staff can act on the order at once.
  await order(buyer, 'jeans_layla', false);
  await admin.goto('/admin');
  await admin.getByRole('button', { name: 'إغلاق الطلب' }).click();
  // The buyer still has time to collect it, so a missed collection is not a possible reason yet.
  await admin.getByLabel('سبب الإغلاق').click();
  await expect(admin.getByRole('listbox').getByRole('option')).toHaveText(['المشتري طلب الإلغاء', 'مشكلة في القطعة']);
  await admin.keyboard.press('Escape');
  await shot(admin, 'close');
  await admin.getByRole('button', { name: 'تأكيد الإغلاق' }).click();
  await expect(admin.getByRole('button', { name: 'إغلاق الطلب' })).toHaveCount(0);

  await order(buyer, 'jeans_layla', true);
  await admin.reload();
  await admin.getByRole('button', { name: 'تسليم للمندوب' }).click();
  await admin.getByRole('button', { name: 'تأكيد استلام المندوب' }).click();
  await admin.getByRole('button', { name: 'تسليم وتحصيل المبلغ' }).click();
  await admin.getByRole('button', { name: 'تأكيد التسليم والتحصيل' }).click();
  await admin.getByRole('tab', { name: /الصندوق والتسويات/ }).click();
  await expect(admin.getByRole('heading', { name: /نقود مع التوصيل/ })).toBeVisible();
  await shot(admin, 'courier-cash');
  await admin.getByRole('button', { name: 'وصل المبلغ إلى المحل' }).click();
  await expect(admin.getByRole('heading', { name: /نقود مع التوصيل/ })).toHaveCount(0);

  await admin.close();
  await buyer.close();
});
