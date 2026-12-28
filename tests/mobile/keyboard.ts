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

async function expectFocusNamed(page: Page, name: string | RegExp) {
  await expect(page.locator(':focus')).toHaveAccessibleName(name);
}

/** Signs a new account in with the keyboard alone: open phone sign-in, phone, code (with one wrong try), profile, welcome. */
export async function keyboardSignIn(page: Page) {
  const keys = page.keyboard;
  await tabTo(page, page.getByRole('button', { name: 'المتابعة برقم الهاتف' }));
  await keys.press('Enter');
  const phone = page.getByRole('textbox', { name: 'رقم هاتفك' });
  await tabTo(page, phone);
  await keys.type('123456');
  await expect(page.getByRole('button', { name: 'متابعة' })).toBeDisabled();
  await expect(page.getByText(/اكتب الرقم كاملاً/)).toBeVisible();
  await checkAccessibility(page);
  await expect(phone).toBeFocused();
  await keys.press('ControlOrMeta+a');
  await keys.type('0599887766');
  await keys.press('Enter');
  const input = page.getByRole('textbox', { name: 'رمز التحقق' });
  const devCode = page.getByText(/رمز التطوير المحلي/).locator('..').locator('bdi');
  await expect(input).toBeFocused();
  const wrong = (Number(await devCode.innerText()) + 1) % 1000000;
  await keys.type(String(wrong).padStart(6, '0'));
  await expect(page.getByRole('alert')).toHaveText(/\p{Script=Arabic}/u);
  await checkAccessibility(page);
  await expect(input).toBeFocused();
  await keys.press('Shift+Tab');
  await expectFocusNamed(page, 'تغيير');
  await keys.press('Enter');
  await expect(phone).toBeFocused();
  await keys.press('ControlOrMeta+a');
  await keys.type('0599887767');
  await keys.press('Enter');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await keys.type(await devCode.innerText());
  await expect(page.getByRole('heading', { name: 'عرّفنا بك' })).toBeVisible();
  await checkAccessibility(page);
  await tabTo(page, page.getByRole('textbox', { name: 'الاسم الظاهر للمشترين' }));
  await keys.type('سارة');
  await keys.press('Tab');
  await expectFocusNamed(page, 'جنين');
  await keys.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'قباطية' })).toBeChecked();
  await keys.press('Tab');
  await expectFocusNamed(page, /18 عاماً/);
  await keys.press('Space');
  await keys.press('Tab');
  await expectFocusNamed(page, 'ابدأ التسوق');
  await keys.press('Enter');
  await expect(page.getByRole('heading', { name: 'أهلاً سارة' })).toBeVisible();
  await checkAccessibility(page);
}
