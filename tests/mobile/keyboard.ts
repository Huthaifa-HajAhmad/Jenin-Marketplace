import { expect, type Locator, type Page } from '@playwright/test';
import { checkAccessibility } from './accessibility';

export async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  const limit = await page.locator('a, button, input, select, textarea, [tabindex]').count() + 2;
  for (let n = 0; n < limit; n++) {
    if (await target.evaluate(node => node === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

export async function keyboardSignIn(page: Page) {
  const keys = page.keyboard;
  await tabTo(page, page.getByRole('textbox', { name: 'رقم الهاتف' }));
  await keys.type('123456');
  await expect(page.getByRole('button', { name: 'إرسال رمز التحقق' })).toBeDisabled();
  await expect(page.getByText(/اكتب الرقم كاملاً مع رمز الدولة/)).toBeVisible();
  await checkAccessibility(page);
  await expect(page.getByLabel('رقم الهاتف')).toBeFocused();
  await keys.press('ControlOrMeta+a');
  await keys.type('0599887766');
  await keys.press('Tab');
  await expect(page.getByRole('button', { name: 'إرسال رمز التحقق' })).toBeFocused();
  await keys.press('Enter');
  const input = page.getByRole('textbox', { name: /رمز التحقق/ });
  const devCode = page.getByText(/رمز التطوير المحلي/).locator('../..').locator('bdi');
  await expect(input).toBeFocused();
  const wrong = (Number(await devCode.innerText()) + 1) % 1000000;
  await keys.type(String(wrong).padStart(6, '0'));
  await tabTo(page, page.getByRole('button', { name: 'تأكيد الرمز والدخول' }));
  await keys.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(/\p{Script=Arabic}/u);
  await checkAccessibility(page);
  await expect(input).toBeFocused();
  await keys.press('Shift+Tab');
  await keys.press('Shift+Tab');
  await expect(page.getByLabel('رقم الهاتف')).toBeFocused();
  await keys.press('ControlOrMeta+a');
  await keys.type('0599887767');
  await keys.press('Tab');
  await keys.press('Enter');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await keys.type(await devCode.innerText());
  for (const label of [/اسم المستخدم/, /القرية \/ البلدة \/ المدينة/, /أؤكد أن عمري/, /تأكيد الرمز والدخول/]) {
    await keys.press('Tab');
    await expect(page.locator(':focus')).toHaveAccessibleName(label);
  }
  await keys.press('Enter');
  await expect(page.getByRole('heading', { name: /حسابك موثّق/ })).toBeFocused();
}
