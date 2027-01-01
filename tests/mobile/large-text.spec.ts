import { expect, test } from '@playwright/test';
import { account } from './rehearsal';
import { cleanupStage, origin, startStage } from './staging';

test.beforeEach(async () => {
  await startStage();
});

test.afterEach(async () => {
  await cleanupStage();
});

const SIGNED_IN_ROUTES = [
  ['/', 'فستان سهرة مطرز'],
  ['/items/lst_seed_dress_merchant', 'أضف إلى السلة'],
  ['/sell', 'إضافة قطعة جديدة'],
  ['/my-listings', 'إعلاناتي'],
  ['/favorites', 'عمليات البحث المحفوظة'],
  ['/cart', 'سلة المشتريات'],
  ['/orders', 'طلباتي'],
  ['/auth', 'حسابك موثّق وجاهز'],
  ['/messages', 'الرسائل'],
  ['/statement', 'كشف الحساب'],
  ['/donations', 'عباية سوداء'],
  ['/notifications', 'الإشعارات'],
  ['/disputes', 'الإرجاع والشكاوى'],
  ['/reviews', 'التقييمات'],
  ['/reports', 'تقارير التشغيل'],
  ['/admin', 'الإعلانات'],
  ['/admin?tab=finance', 'التسويات الأسبوعية'],
  ['/admin?tab=team', 'إعدادات المحل والفريق'],
  ['/help', 'أسئلة شائعة'],
  ['/terms', 'الشراء والاستلام'],
  ['/privacy', 'ما نحفظه'],
] as const;

test('the advanced sell form with an extra size fits inside 360px at 200% text size', async ({ browser }) => {
  const page = await account(browser, origin, '+970599000001', 360);
  await page.goto('/sell');
  await page.getByText('خيارات إضافية ومتقدمة').click();
  await page.getByRole('button', { name: 'خيارات متقدمة' }).click();
  await page.getByRole('button', { name: 'إضافة مقاس آخر' }).click();
  await page.getByRole('button', { name: 'يوجد عيوب' }).click();
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
  await expect(page.getByRole('textbox', { name: 'المقاس 2' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.close();
});

test('all signed-in routes fit inside 360px at 200% text size', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await account(browser, origin, '+970599000001', 360);
  try {
    for (const [route, content] of SIGNED_IN_ROUTES) {
      await page.goto(route);
      await expect(page.locator('main').getByText(content).filter({ visible: true }).first()).toBeVisible();
      await page.evaluate(async () => {
        document.documentElement.style.fontSize = '32px';
        await document.fonts.ready;
      });
      // Let layout settle after resizing root font size.
      await page.waitForTimeout(50);

      const report = await page.evaluate(() => {
        const vw = 360;
        const sw = document.documentElement.scrollWidth;
        if (sw <= vw) return { sw, vw, offenders: [] as string[] };
        const offenders: string[] = [];
        for (const el of document.querySelectorAll('body *')) {
          const style = getComputedStyle(el);
          if (style.position === 'fixed') continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          let insideScroll = false;
          for (let p = el.parentElement; p; p = p.parentElement) {
            const ox = getComputedStyle(p).overflowX;
            if ((ox === 'auto' || ox === 'scroll') && p.getBoundingClientRect().width <= vw + 2) {
              insideScroll = true;
              break;
            }
          }
          if (insideScroll) continue;
          const parentRect = el.parentElement?.getBoundingClientRect();
          const overflowsParent = parentRect ? rect.width > parentRect.width + 1 : false;
          if (overflowsParent || rect.left < -2) {
            const label = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
            const cls = typeof el.className === 'string' ? el.className.slice(0, 90) : '';
            offenders.push(`${el.tagName} w=${Math.round(rect.width)} pw=${parentRect ? Math.round(parentRect.width) : 0} left=${Math.round(rect.left)} "${label}" (${cls})`);
            if (offenders.length >= 20) break;
          }
        }
        return { sw, vw, offenders };
      });

      expect.soft(
        report.sw,
        `${route} scrollWidth=${report.sw} (viewport=${report.vw})\n${report.offenders.join('\n')}`,
      ).toBeLessThanOrEqual(360);
    }
  } finally {
    await page.close();
  }
});
