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
  const rootStyle = getComputedStyle(document.documentElement);
  const rootFontPx = parseFloat(rootStyle.fontSize) || 16;
  const resolveSpacePx = (token: string): number | null => {
    if (/^\d+(?:\.\d+)?$/.test(token)) return Number(token) * rootFontPx * 0.25;
    const raw = rootStyle.getPropertyValue(`--spacing-${token}`).trim();
    if (!raw) return null;
    if (raw.endsWith('px')) return parseFloat(raw);
    if (raw.endsWith('rem')) return parseFloat(raw) * rootFontPx;
    return null;
  };
  for (const parent of document.querySelectorAll('main [class*="space-y-"]')) {
    const match = String(parent.className).match(/(?:^|\s)space-y-([a-z0-9.-]+)/);
    const token = match?.[1];
    if (!token || token === 'reverse') continue;
    const wanted = resolveSpacePx(token);
    if (wanted === null || !Number.isFinite(wanted) || wanted <= 0) {
      lost.push(`unrecognized spacing token: space-y-${token}`);
      continue;
    }
    const children = [...parent.children].filter((child) =>
      child.getBoundingClientRect().height > 1 && !['absolute', 'fixed'].includes(getComputedStyle(child).position));
    children.slice(1).forEach((child, i) => {
      const gap = child.getBoundingClientRect().top - children[i]!.getBoundingClientRect().bottom;
      if (gap < wanted - 1.5) lost.push(`${children[i]!.textContent?.trim().slice(0, 30)}: ${Math.round(gap)}px, wanted ${wanted}px (space-y-${token})`);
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
