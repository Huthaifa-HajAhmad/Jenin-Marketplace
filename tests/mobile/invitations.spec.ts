import path from 'node:path';
import { expect, test } from '@playwright/test';
import { openDatabase } from '../../src/server/db/connection';
import { issueInvite, revokeInvite } from '../../src/server/services/invitations';
import { cleanupStage, origin, startStage } from './staging';
import { confirmSender } from '../../src/server/services/staff-confirmation';

test.afterEach(async () => { await cleanupStage(); });

test('staff check the WhatsApp reference before the inviting browser signs in', async ({ page }) => {
  const directory = await startStage(true, '970599111222');
  const { sqlite } = openDatabase(path.join(directory, 'jenin.db'));
  try {
    const { token } = issueInvite(sqlite);
    await page.goto(origin + '/auth#invite=' + token);
    await page.getByPlaceholder(/970\s*599/).fill('٠٥٩٩٨٨٧٧٦٦');
    await page.getByRole('button', { name: 'إرسال رمز التحقق' }).click();
    const link = page.getByRole('link', { name: /إرسال المرجع/ });
    await expect(link).toHaveAttribute('href', /^https:\/\/wa.me\/970599111222\?text=otp_/);
    const reference = new URL((await link.getAttribute('href'))!).searchParams.get('text')!;
    await expect(page.getByText(/رمز التطوير المحلي/)).toHaveCount(0);
    const signIn = page.getByRole('button', { name: 'تحقق من التأكيد' });
    await signIn.click();
    await expect(page.getByText(/بانتظار تأكيد الموظف/)).toBeVisible();
    expect(confirmSender(sqlite, reference, '+970599887766', new Date())).toBe(true);
    await signIn.click();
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
    await page.getByPlaceholder(/970\s*599/).fill('0599887766');
    await page.getByRole('button', { name: 'إرسال رمز التحقق' }).click();
    const code = await page.locator('bdi').filter({ hasText: /^\d{6}$/ }).innerText();
    await page.getByPlaceholder('123456', { exact: true }).fill(code);
    await page.getByRole('button', { name: 'تأكيد الرمز والدخول' }).click();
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

test('operator bootstraps admin login, issues invite, and confirms a participant from /admin', async ({ browser }) => {
  const bootstrapToken = 'mobile-bootstrap-secret-2026';
  await startStage(true, '970599111222', {
    PILOT_PAYMENTS: 'cash_only',
    ADMIN_PHONE: '+970599000001',
    ADMIN_BOOTSTRAP_TOKEN: bootstrapToken,
  });
  const adminCtx = await browser.newContext({ viewport: { width: 320, height: 780 } });
  const userCtx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  try {
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(origin + '/auth');
    await adminPage.getByPlaceholder(/970\s*599/).fill('+970599000001');
    await adminPage.getByRole('button', { name: 'إرسال رمز التحقق' }).click();
    await expect(adminPage.getByRole('link', { name: /الاتصال برقم المحل/ })).toHaveAttribute('href', 'tel:+970599111222');
    await adminPage.getByText('تأكيد دخول المشرف الأول (رمز التهيئة)').click();
    await adminPage.getByLabel('رمز التهيئة الإداري').fill(bootstrapToken);
    await adminPage.getByRole('button', { name: 'تأكيد رمز التهيئة' }).click();
    await expect(adminPage.getByText('تم تأكيد طلب المشرف')).toBeVisible();
    await adminPage.getByRole('button', { name: 'تحقق من التأكيد' }).click();
    await expect(adminPage.getByRole('heading', { name: 'حسابك موثّق وجاهز' })).toBeVisible();

    await adminPage.goto(origin + '/admin');
    await expect(adminPage.getByText('تأكيد أرقام الهواتف')).toBeVisible();
    await adminPage.getByRole('button', { name: 'إصدار رابط دعوة جديد' }).click();
    const inviteUrl = await adminPage.locator('bdi', { hasText: /\/auth#invite=/ }).innerText();
    expect(await adminPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    const userPage = await userCtx.newPage();
    await userPage.goto(inviteUrl);
    await userPage.getByPlaceholder(/970\s*599/).fill('٠٥٩٩٥٥٤٤٣٣');
    await userPage.getByRole('button', { name: 'إرسال رمز التحقق' }).click();
    const waLink = userPage.getByRole('link', { name: /إرسال المرجع/ });
    const reference = new URL((await waLink.getAttribute('href'))!).searchParams.get('text')!;

    await adminPage.getByLabel('المرجع الوارد').fill(reference);
    await adminPage.getByLabel('رقم المرسل الظاهر مع رمز الدولة').fill('+970599554433');
    await adminPage.getByLabel(/ملاحظة التحقق/).fill('مكالمة واردة');
    await adminPage.getByRole('button', { name: 'تأكيد رقم المشارك' }).click();
    await expect(adminPage.getByText('تم تأكيد رقم المشارك بنجاح')).toBeVisible();
    const auditItem = adminPage.getByRole('listitem').filter({ hasText: 'مكالمة واردة' });
    await expect(auditItem).toBeVisible();
    await expect(auditItem).toContainText('+9705***433');
    await expect(auditItem).not.toContainText('970599554433');

    await userPage.getByRole('button', { name: 'تحقق من التأكيد' }).click();
    await expect(userPage.getByRole('heading', { name: 'حسابك موثّق وجاهز' })).toBeVisible();
  } finally {
    await Promise.all([adminCtx.close(), userCtx.close()]);
  }
});
