import { expect, type Locator, type Page } from '@playwright/test';

export async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let n = 0; n < 30; n++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate(node => node === document.activeElement)) return;
  }
  await expect(target).toBeFocused();
}

export async function keyboardSignIn(page: Page) {
  const keys = page.keyboard;
  await tabTo(page, page.getByRole('textbox', { name: 'رقم الهاتف' }));
  await keys.type('123456');
  await keys.press('Tab');
  await expect(page.getByRole('button', { name: 'إرسال رمز التحقق' })).toBeFocused();
  await keys.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(/\p{Script=Arabic}/u);
  await tabTo(page, page.getByLabel('رقم الهاتف'));
  await keys.press('ControlOrMeta+a');
  await keys.type('0599887766');
  await keys.press('Tab');
  await keys.press('Enter');
  await expect(page.getByRole('textbox', { name: /رمز التحقق/ })).toBeFocused();
  await keys.type(await page.locator('bdi').filter({ hasText: /^\d{6}$/ }).innerText());
  for (const label of [/الاسم المستعار/, /البلدة/, /أؤكد أن عمري/, /تأكيد الرمز والدخول/]) {
    await keys.press('Tab');
    await expect(page.locator(':focus')).toHaveAccessibleName(label);
  }
  await keys.press('Enter');
  await expect(page.getByRole('heading', { name: /حسابك موثّق/ })).toBeFocused();
}
