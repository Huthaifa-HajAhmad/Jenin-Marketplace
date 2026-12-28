import { expect, test } from '@playwright/test';
import { account } from './rehearsal';
import { cleanupStage, origin, startStage } from './staging';

test.beforeEach(async () => { await startStage(); });
test.afterEach(async () => { await cleanupStage(); });

test('a delivery carries its address to staff, and the buyer can still cancel it', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const photo = (name: string) => info.outputPath(`${name}.png`);
  const admin = await account(browser, origin, '+970599000001');
  const buyer = await account(browser, origin, '+970599444444');

  await admin.goto('/admin?tab=team');
  await admin.getByLabel('اسم المحل').fill('محل السوق');
  await admin.getByLabel('العنوان').fill('شارع حيفا، قرب البلدية');
  await admin.getByLabel('ساعات الدوام').fill('السبت إلى الخميس 9–18');
  await admin.getByLabel('رقم واتساب (اختياري)').fill('0592222222');
  await admin.getByRole('button', { name: 'حفظ بيانات المحل' }).click();
  await expect(admin.getByText('تم حفظ بيانات المحل.')).toBeVisible();

  await buyer.goto('/items/lst_seed_dress_merchant');
  await buyer.getByRole('button', { name: /أضف إلى السلة/ }).click();
  await buyer.getByRole('link', { name: 'السلة', exact: true }).click();
  await expect(buyer.getByText('شارع حيفا، قرب البلدية')).toBeVisible();
  await buyer.getByRole('radio', { name: /توصيل مُجمّع/ }).check();
  await buyer.getByRole('button', { name: /حجز القطع لمدة/ }).click();
  await expect(buyer.getByLabel('الشارع وأقرب معلم')).toBeFocused();
  await buyer.getByRole('button', { name: /تأكيد وإرسال الطلبات/ }).click();
  await expect(buyer.getByText('اكتب الشارع وأقرب معلم.')).toBeVisible();
  await buyer.screenshot({ path: photo('address'), animations: 'disabled' });
  await buyer.getByLabel('الشارع وأقرب معلم').fill('شارع المدرسة، بجانب المسجد');
  await buyer.getByRole('button', { name: /تأكيد وإرسال الطلبات/ }).click();
  await expect(buyer.getByRole('status').filter({ hasText: /طلب بنجاح/ })).toBeFocused();

  await admin.goto('/admin');
  await expect(admin.getByText(/شارع المدرسة، بجانب المسجد/)).toBeVisible();
  await admin.screenshot({ path: photo('admin'), fullPage: true, animations: 'disabled' });

  await buyer.getByRole('button', { name: 'إلغاء الطلب' }).click();
  await buyer.screenshot({ path: photo('cancel'), fullPage: true, animations: 'disabled' });
  await buyer.getByRole('button', { name: 'نعم، ألغِ الطلب' }).click();
  await expect(buyer.getByRole('status').filter({ hasText: 'تم إلغاء الطلب.' })).toBeFocused();
  await buyer.goto('/help');
  await expect(buyer.getByRole('link', { name: 'واتساب' })).toBeVisible();
  await buyer.screenshot({ path: photo('help'), fullPage: true, animations: 'disabled' });

  await admin.close();
  await buyer.close();
});
