import path from 'node:path';
import { phoneRequestCode } from '../../src/shared/phone-request-code';
import { expect, test, type Locator } from '@playwright/test';
import { openDatabase } from '../../src/server/db/connection';
import { setAdminPassword } from '../../src/server/services/admin-password';
import { ensureBootstrapAdmin, issueInvite, revokeInvite } from '../../src/server/services/invitations';
import { checkAccessibility } from './accessibility';
import { cleanupStage, origin, startStage } from './staging';
import { confirmSender } from '../../src/server/services/staff-confirmation';
import { completeProfile, skipStory } from './onboarding';

/** The staff link at the end of the ready-made WhatsApp message. */
async function staffLink(whatsappLink: Locator) {
  const message = new URL((await whatsappLink.getAttribute('href'))!).searchParams.get('text')!;
  return message.split('\n').at(-1)!;
}

test.afterEach(async () => { await cleanupStage(); });

test('staff check the WhatsApp reference before the inviting browser signs in', async ({ page }) => {
  const directory = await startStage(true, '970599111222');
  const { sqlite } = openDatabase(path.join(directory, 'jenin.db'));
  try {
    const { token } = issueInvite(sqlite);
    await page.goto(origin + '/auth#invite=' + token);
    await skipStory(page);
    await page.getByLabel('رقم هاتفك').fill('٠٥٩٩٨٨٧٧٦٦');
    await page.getByRole('button', { name: 'متابعة' }).click();
    const link = page.getByRole('link', { name: 'افتح واتساب' });
    await expect(link).toHaveAttribute('href', /^https:\/\/wa.me\/970599111222\?text=/);
    const reference = new URL(await staffLink(link)).searchParams.get('request')!;
    await expect(page.getByText(/رمز التطوير المحلي/)).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'بانتظار رسالتك' })).toBeVisible();
    expect(confirmSender(sqlite, reference, '+970599887766', new Date())).toBe(true);
    await completeProfile(page, 'سارة');
    await expect(page).toHaveURL(origin + '/auth');
    expect((await page.request.get(origin + '/api/listings')).status()).toBe(200);
  } finally {
    sqlite.close();
  }
});

test('an invitation opens private photos until the operator removes access', async ({ page, request }) => {
  const directory = await startStage(true);
  const { sqlite } = openDatabase(path.join(directory, 'jenin.db'));
  try {
    const { id, token } = issueInvite(sqlite);
    const key = sqlite.prepare(`SELECT display_key FROM listing_photos p JOIN listings l
      ON l.id = p.listing_id WHERE l.listing_type = 'sale' LIMIT 1`).pluck().get();
    const photo = origin + '/uploads/' + key;
    expect((await request.get(photo)).status()).toBe(403);
    await page.goto(origin + '/auth#invite=' + token);
    await skipStory(page);
    await page.getByLabel('رقم هاتفك').fill('0599887766');
    await page.getByRole('button', { name: 'متابعة' }).click();
    const code = await page.locator('bdi').filter({ hasText: /^\d{6}$/ }).innerText();
    await page.getByLabel('رمز التحقق').fill(code);
    await completeProfile(page, 'سارة');
    await expect(page).toHaveURL(origin + '/auth');
    const response = await page.request.get(photo);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toContain('no-store');
    revokeInvite(sqlite, id);
    expect((await page.request.get(photo)).status()).toBe(403);
  } finally {
    sqlite.close();
  }
});

test('the main admin signs in with a password, issues invite, and confirms a participant from /admin', async ({ browser }) => {
  const password = 'زيتون-جنين-2026';
  const directory = await startStage(true, '970599111222', {
    PILOT_PAYMENTS: 'cash_only',
    ADMIN_PHONE: '+970599000001',
  });
  const { sqlite } = openDatabase(path.join(directory, 'jenin.db'));
  const { userId } = ensureBootstrapAdmin(sqlite, '+970599000001', new Date().toISOString());
  await setAdminPassword(sqlite, userId, password);
  sqlite.close();
  const adminCtx = await browser.newContext({ viewport: { width: 320, height: 780 } });
  const userCtx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  try {
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(origin + '/auth');
    await skipStory(adminPage);
    await adminPage.getByLabel('رقم هاتفك').fill('+970599000001');
    await adminPage.getByRole('button', { name: 'متابعة' }).click();
    await adminPage.getByLabel('كلمة السر', { exact: true }).fill('wrong-password');
    await adminPage.getByRole('button', { name: 'دخول', exact: true }).click();
    await expect(adminPage.getByRole('alert')).toContainText('كلمة السر غير صحيحة');
    await checkAccessibility(adminPage);
    expect(await adminPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await adminPage.getByLabel('كلمة السر', { exact: true }).fill(password);
    await adminPage.getByRole('button', { name: 'دخول', exact: true }).click();
    await expect(adminPage.getByRole('heading', { name: 'حسابك موثّق وجاهز' })).toBeVisible({ timeout: 10_000 });

    await adminPage.goto(origin + '/admin?tab=team');
    await expect(adminPage.getByText('تأكيد أرقام الهواتف')).toBeVisible();
    // The cards above the button have finished loading, so it no longer moves.
    await expect(adminPage.getByText(/آخر نسخة احتياطية/)).toBeVisible();
    await expect(adminPage.getByText(/لا أحد ينتظر/)).toBeVisible();
    await adminPage.getByRole('button', { name: 'إصدار رابط دعوة جديد' }).click();
    const inviteUrl = await adminPage.locator('bdi', { hasText: /\/auth#invite=/ }).innerText();
    expect(await adminPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    const userPage = await userCtx.newPage();
    await userPage.goto(inviteUrl);
    await skipStory(userPage);
    await userPage.getByLabel('رقم هاتفك').fill('٠٥٩٩٥٥٤٤٣٣');
    await userPage.getByRole('button', { name: 'متابعة' }).click();
    const waLink = userPage.getByRole('link', { name: 'افتح واتساب' });
    const requestLink = await staffLink(waLink);

    // The request appears by itself, without reloading the staff page.
    const waiting = adminPage.getByRole('listitem').filter({ hasText: '+970 599 55• •••' });
    await expect(waiting).toBeVisible({ timeout: 10_000 });
    // Only the visitor knows the code, so the staff page must never show it.
    const code = phoneRequestCode(new URL(requestLink).searchParams.get('request')!);
    await expect(waiting).not.toContainText(code);

    // Staff tap the link inside the WhatsApp message: this request is on screen, and nothing is confirmed yet.
    await adminPage.goto(requestLink);
    await expect(waiting.getByRole('button', { name: 'وصلت رسالته' })).toBeInViewport({ ratio: 1 });
    await expect(waiting).toContainText('مشارك جديد');
    expect(await adminPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    // A sender with another number is refused; the number that asked is accepted.
    const sender = waiting.getByLabel(/آخر 4 أرقام/);
    await sender.fill('9999');
    await expect(waiting.getByRole('button', { name: 'وصلت رسالته' })).toBeDisabled();
    await sender.fill('4433');
    await waiting.getByRole('button', { name: 'وصلت رسالته' }).click();
    await expect(adminPage.getByText(/^تم تأكيد/)).toBeVisible();
    await expect(waiting).toHaveCount(0);
    await adminPage.getByText('آخر التأكيدات').click();
    const auditItem = adminPage.getByRole('listitem').filter({ hasText: 'رسالة واتساب' });
    await expect(auditItem).toBeVisible();
    await expect(auditItem).toContainText('+9705***433');
    await expect(auditItem).not.toContainText('970599554433');

    await completeProfile(userPage, 'مشارك');
  } finally {
    await Promise.all([adminCtx.close(), userCtx.close()]);
  }
});
