import { expect, type Page } from '@playwright/test';

/** A first visit opens with the story; one tap leads to the phone number. */
export async function skipStory(page: Page) {
  await page.getByRole('button', { name: 'تخطٍّ' }).click();
}

/** Fills the onboarding's "tell us about yourself" step for a new account and waits for the welcome. */
export async function completeProfile(page: Page, name: string, town = 'جنين') {
  await expect(page.getByRole('heading', { name: 'عرّفنا بك' })).toBeVisible({ timeout: 10_000 });
  await page.getByLabel('الاسم الظاهر للمشترين').fill(name);
  await page.locator('label').filter({ hasText: new RegExp(`^${town}$`) }).click();
  await page.getByRole('checkbox', { name: /18 عاماً/ }).check();
  await page.getByRole('button', { name: 'ابدأ التسوق' }).click();
  await expect(page.getByRole('heading', { name: `أهلاً ${name}` })).toBeVisible();
}
