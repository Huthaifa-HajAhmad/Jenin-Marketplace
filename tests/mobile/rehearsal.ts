import { tabTo } from './keyboard';
import { expect, type Browser, type Page } from '@playwright/test';

export async function account(browser: Browser, origin: string, phone: string, width = 360) {
  const page = await browser.newPage({
    baseURL: origin, viewport: { width, height: 800 }, locale: 'ar-PS',
    isMobile: browser.browserType().name() !== 'firefox', hasTouch: true,
  });
  page.setDefaultTimeout(4500);
  await page.route('https://**/*', route => route.abort());
  await signIn(page, phone, origin);
  return page;
}

export async function signIn(page: Page, phone: string, origin: string) {
  const otp = await page.request.post(new URL('/api/auth/request-otp', origin).href, { data: { phone } });
  const { devCode } = await otp.json();
  const verified = await page.request.post(new URL('/api/auth/verify-otp', origin).href, {
    data: { phone, code: devCode, isAdultConfirmed: true },
  });
  expect(verified.ok(), await verified.text()).toBe(true);
}

async function act(page: Page, name: RegExp, suffix: string) {
  const [response] = await Promise.all([page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(suffix), { timeout: 6000 }),
    page.getByRole('button', { name }).click({ timeout: 5000 })]);
  expect(response.ok(), name.toString() + ' ' + await response.text()).toBe(true);
  return response.json();
}

async function buy(page: Page, item: string) {
  await page.goto('/items/lst_seed_' + item);
  await act(page, /أضف إلى السلة/, '/cart/items');
  await page.getByRole('link', { name: 'السلة', exact: true }).click();
  await tabTo(page, page.getByRole('radio', { name: /استلام مجاني/ }));
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: /حجز القطع لمدة/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /تأكيد وإرسال الطلبات/ })).toBeFocused();
  const submitted = page.waitForResponse(r => r.url().endsWith('/submit'));
  await page.keyboard.press('Enter');
  const result = await (await submitted).json();
  expect(result.orders).toHaveLength(1);
  await expect(page.getByRole('status').filter({ hasText: /طلب بنجاح/ })).toBeFocused();
  return result.orders[0].id as string;
}

async function balance(page: Page, pending: number, fee: number, disputedHeldAgorot = 0) {
  const statement = await page.request.get('/api/seller/statement');
  const data = await statement.json();
  const amounts = data.entries.filter((e: { entryType: string }) => e.entryType.includes('commission'));
  expect(amounts.reduce((sum: number, e: { amountAgorot: number }) => sum - e.amountAgorot, 0)).toBe(fee);
  expect(data).toMatchObject({ summary: {
    disputedHeldAgorot, pendingEligibilityAgorot: pending, commissionNetAgorot: 0, reconciliationDiffAgorot: 0,
  } });
}

/** How the pages print an id. */
const shortReference = (id: string) => `#${id.slice(id.indexOf('_') + 1).slice(0, 8)}`;

async function handOver(admin: Page, suffix: string) {
  await admin.getByRole('button', { name: 'تسليم وتحصيل المبلغ' }).click();
  await act(admin, /تأكيد التسليم والتحصيل/, suffix);
}

async function sales(buyer: Page, shop: Page, admin: Page, owner: Page) {
  const id = await buy(buyer, 'dress_merchant');
  await buyer.goto('/auth');
  await buyer.getByText('الأمان وإعدادات الحساب').click();
  await buyer.getByRole('button', { name: 'حذف الحساب نهائياً' }).click();
  await buyer.getByRole('button', { name: 'تأكيد حذف الحساب' }).click();
  await expect(buyer.getByRole('alert')).toContainText('أكمل المعاملات المعلّقة');
  await expect(buyer.getByRole('heading', { name: 'حسابك موثّق وجاهز' })).toBeVisible();
  for (const page of [shop, admin]) {
    const deletion = await page.request.delete('/api/auth/account', { data: { confirm: true } });
    expect(deletion.status()).toBe(page === admin ? 403 : 409);
  }
  await shop.goto('/my-listings');
  await act(shop, /تأكيد التجهيز/, id + '/confirm');
  await admin.goto('/admin');
  await act(admin, /وصلت القطعة إلى المحل/, id + '/arrive-hub');
  await expect(admin.getByRole('button', { name: /وصلت القطعة إلى المحل/ })).toHaveCount(0);
  await handOver(admin, id + '/handover');
  await balance(shop, 16150, 850);
  await admin.getByText(/طلبات منتهية/).click();
  await admin.getByRole('button', { name: 'إيقاف صرف مبلغ البائع' }).click();
  await act(admin, /تأكيد الإيقاف/, '/dispute-hold');
  await balance(shop, 0, 850, 16150);
  // A disputed order leaves the finished group, so wait for it in its new place.
  await expect(admin.getByText('متنازع عليه')).toBeVisible();
  await admin.getByRole('button', { name: 'استرداد كامل للمشتري' }).click();
  const refund = await act(admin, /تأكيد الاسترداد/, id + '/full-refund');
  expect(refund).toMatchObject({ refundedAgorot: 17000, commissionReversedAgorot: 850, receiptRef: expect.any(String) });
  await balance(shop, 0, 0);
  const managed = await buy(buyer, 'jeans_layla');
  await admin.reload();
  await handOver(admin, managed + '/handover');
  await balance(owner, 8000, 2000);
  const orders = await (await buyer.request.get('/api/orders/buyer')).json();
  expect(orders.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ id, paymentStatus: 'refunded' }),
    expect.objectContaining({ id: managed, paymentStatus: 'collected' }),
  ]));
}

async function recordFee(admin: Page, id: string) {
  const amount = admin.getByLabel('المبلغ المستلم بالشيكل');
  const submit = admin.getByRole('button', { name: 'تسجيل رسوم الفحص' });
  await expect(admin.getByText(shortReference(id), { exact: true })).toBeVisible();
  await amount.fill('٤٫٥٠');
  await expect(amount).toHaveAttribute('aria-invalid', 'true');
  await expect(amount).toHaveAccessibleDescription('يجب أن يطابق المبلغ رسوم الفحص.');
  await admin.getByLabel('مستلم النقد').click();
  await admin.getByRole('option', { name: 'المندوب', exact: true }).click();
  await admin.getByLabel('أؤكد استلام المبلغ نقداً').check();
  await expect(submit).toBeDisabled();
  await amount.fill('٥٫٠٠');
  await expect(submit).toBeDisabled();
  await admin.getByLabel('أؤكد استلام المبلغ نقداً').check();
  await expect(submit).toBeEnabled();
  const request = admin.waitForRequest(r => r.url().endsWith(id + '/collect-fee'));
  const fee = await act(admin, /^تسجيل رسوم الفحص$/, id + '/collect-fee');
  const submission = await request;
  const replay = await admin.request.post(submission.url(), { data: submission.postDataJSON() });
  expect(await replay.json()).toMatchObject({ receiptRef: fee.receiptRef });
  expect(fee.feeCollectionStatus).toBe('collected_cash');
  await expect(admin.getByRole('status').getByText(fee.receiptRef, { exact: true })).toBeVisible();
  await expect(submit).toHaveCount(0);
  await admin.reload();
  await admin.getByText(/فحوصات منتهية أو محصّلة/).click();
  await expect(admin.getByText(fee.receiptRef, { exact: true })).toBeVisible();
  const duplicate = await admin.request.post('/api/admin/inspections/' + id + '/collect-fee', {
    data: { custodian: 'shop', actualCollectedAgorot: 500 },
  });
  expect(duplicate.status()).toBe(409);
  return fee;
}

async function inspection(buyer: Page, shop: Page, admin: Page) {
  const stock = async () => {
    const response = await buyer.request.get('/api/listings/lst_seed_jacket_personal_of_merchant');
    return (await response.json()).listing.variants[0].availableStock;
  };
  expect(await stock()).toBe(1);
  await buyer.goto('/items/lst_seed_jacket_personal_of_merchant');
  const { inspection } = await act(buyer, /طلب فحص مسبق/, '/inspections/request');
  await shop.goto('/my-listings');
  await act(shop, /تأكيد وحجز للفحص/, inspection.id + '/confirm');
  expect(await stock()).toBe(0);
  await admin.goto('/admin');
  await act(admin, /^مطابقة للوصف$/, inspection.id + '/report');
  await buyer.goto('/orders');
  await expect(buyer.getByText(/رسوم الفحص المستحقة عليك/)).toBeVisible();
  await act(buyer, /تراجع وتحرير القطعة/, inspection.id + '/decide');
  await expect(buyer.getByRole('status').filter({ hasText: /تم إلغاء طلب الفحص/ })).toBeFocused();
  expect(await stock()).toBe(1);
  await admin.reload();
  const fee = await recordFee(admin, inspection.id);
  await buyer.reload();
  await expect(buyer.getByText(shortReference(inspection.id), { exact: true })).toBeVisible();
  await expect(buyer.getByText(fee.receiptRef, { exact: true })).toBeVisible();
  await tabTo(buyer, buyer.getByRole('region', { name: /إيصال رسوم الفحص/ }));
  await expect(buyer.locator(':focus')).toHaveAccessibleName('إيصال رسوم الفحص ' + fee.receiptRef);
  await expect(buyer.getByText(/رسوم الفحص المستحقة عليك/)).toHaveCount(0);
  const seller = await shop.request.get('/api/seller/inspections');
  expect(seller.ok()).toBe(true);
  const sellerHistory = await seller.text();
  expect(sellerHistory).toContain(inspection.id);
  expect(sellerHistory).not.toContain(fee.receiptRef);
  const other = await shop.request.get('/api/inspections/mine');
  expect(other.ok()).toBe(true);
  expect(await other.text()).not.toContain(fee.receiptRef);
  const mine = await buyer.request.get('/api/inspections/mine');
  expect((await mine.json()).items).toMatchObject([{
    id: inspection.id, status: 'declined', feePayer: 'requester',
    feeCollectionStatus: 'collected_cash', feeReceiptRef: expect.any(String),
  }]);
}

async function gift(buyer: Page, owner: Page, outsider: Page, admin: Page) {
  const snapshot = async () => {
    const statement = await owner.request.get('/api/seller/statement');
    const cash = await admin.request.get('/api/admin/staff-reports/cash_settlement_reconciliation');
    expect(cash.ok()).toBe(true);
    const { report } = await cash.json();
    expect(report).toBeDefined();
    return { entries: (await statement.json()).entries, cash: report };
  };
  const before = await snapshot();
  await buyer.goto('/donations');
  await buyer.getByRole('button', { name: 'طلب التبرع بسرية' }).click();
  const result = await act(buyer, /إرسال طلب تبرع خاص/, '/requests');
  expect(result.request).toMatchObject({ itemPriceAgorot: 0, platformCommissionAgorot: 0 });
  await owner.goto('/donations');
  await owner.getByRole('tab', { name: 'تبرعاتي وطلباتي' }).click();
  await act(owner, /اختيار وحجز سري/, result.request.id + '/select');
  const detail = '/api/donations/listings/lst_seed_abaya_donation';
  expect((await outsider.request.get(detail)).status()).toBe(404);
  await act(owner, /تأكيد التسليم وإغلاق التبرع/, result.request.id + '/complete');
  expect((await buyer.request.get(detail)).status()).toBe(200);
  expect((await outsider.request.get(detail)).status()).toBe(404);
  const history = await outsider.request.get('/api/donations/mine');
  expect(history.ok()).toBe(true);
  expect(await history.text()).not.toContain(result.request.id);
  expect(await snapshot()).toEqual(before);
}

export async function rehearse(browser: Browser, origin: string) {
  const pages = await Promise.all(['+970599777444', '+970599111222', '+970599000001', '+972521234567']
    .map(phone => account(browser, origin, phone)));
  const [buyer, shop, admin, owner] = pages as [Page, Page, Page, Page];
  try {
    const identities = await Promise.all(pages.map(async page =>
      (await (await page.request.get('/api/auth/me')).json()).user));
    expect(identities).toMatchObject([
      { role: 'user' },
      { role: 'user', id: 'usr_merchant_yasmeen', aliasName: 'أبو كريم - جنين' },
      { role: 'admin', id: 'usr_admin_jenin', aliasName: 'إدارة سوق جنين' },
      { role: 'user', id: 'usr_seller_layla', aliasName: 'ليلى - قباطية' },
    ]);
    expect(new Set(identities.map(user => user.id)).size).toBe(4);
    await sales(buyer, shop, admin, owner);
    await inspection(buyer, shop, admin);
    await gift(buyer, owner, shop, admin);
  } finally {
    await Promise.all(pages.map(p => p.close()));
  }
}
