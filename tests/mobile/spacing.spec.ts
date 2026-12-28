import { expect, test } from '@playwright/test';
import { signIn } from './rehearsal';
import { cleanupStage, origin, startStage } from './staging';

test.beforeEach(async () => { await startStage(); });
test.afterEach(async () => { await cleanupStage(); });

const ROUTES = ['/', '/items/lst_seed_dress_merchant', '/sell', '/my-listings', '/cart', '/orders', '/auth', '/statement', '/donations',
  '/donations?tab=mine', '/notifications', '/messages', '/disputes', '/reviews', '/reports', '/admin', '/help', '/terms', '/privacy'];

/** Neighbours inside a "space-y-*" parent that sit closer together than that class asks for. */
function lostGaps() {
  const lost: string[] = [];
  for (const parent of document.querySelectorAll('main [class*="space-y-"]')) {
    const step = String(parent.className).match(/(?:^|\s)space-y-([\d.]+)/)?.[1];
    if (!step) continue;
    const wanted = Number(step) * 4;
    const children = [...parent.children].filter((child) =>
      child.getBoundingClientRect().height > 1 && !['absolute', 'fixed'].includes(getComputedStyle(child).position));
    children.slice(1).forEach((child, i) => {
      const gap = child.getBoundingClientRect().top - children[i]!.getBoundingClientRect().bottom;
      if (gap < wanted - 1.5) lost.push(`${children[i]!.textContent?.trim().slice(0, 30)}: ${Math.round(gap)}px, wanted ${wanted}px`);
    });
  }
  return lost;
}

test('headings, boxes and buttons keep the space their section asks for', async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, '+970599000001', origin);
  for (const route of ROUTES) {
    await page.goto(origin + route);
    await page.waitForLoadState('networkidle');
    expect.soft(await page.evaluate(lostGaps), route).toEqual([]);
  }
});
