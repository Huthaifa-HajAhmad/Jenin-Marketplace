// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS } from '../../src/domain/listings/rules';
import { CategoryRail } from '../../src/web/components/listings/CategoryRail';

afterEach(cleanup);

const toggles = () => within(screen.getByRole('group', { name: 'التصنيفات' })).getAllByRole('button')
  .filter((button) => button.hasAttribute('aria-pressed'));

it('offers every category as a named toggle button with its own drawing in a brand circle', () => {
  render(<CategoryRail value="bags" onChange={() => {}} />);
  const buttons = toggles();

  expect(buttons.map((button) => button.textContent)).toEqual([
    'كل التصنيفات',
    ...ALLOWED_CATEGORIES.map((id) => CATEGORY_SPECS[id].labelAr),
  ]);
  const drawings = buttons.map((button) => button.querySelector('svg[aria-hidden="true"]')!);
  expect(new Set(drawings.map((svg) => svg.innerHTML)).size).toBe(buttons.length);
  for (const svg of drawings) expect(svg.parentElement).toHaveClass('bg-brand', 'text-canvas', 'rounded-full');
  expect(buttons.filter((button) => button.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)).toEqual([
    CATEGORY_SPECS.bags.labelAr,
  ]);
});

it('reports the category that was pressed', () => {
  const onChange = vi.fn();
  render(<CategoryRail value="all" onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: CATEGORY_SPECS.abayas.labelAr }));
  expect(onChange).toHaveBeenCalledWith('abayas');
});

it('scrolls the row sideways, and only sideways, so the chosen category is visible', () => {
  const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const isChosen = this.getAttribute('aria-pressed') === 'true';
    return { left: isChosen ? -200 : 0, right: isChosen ? -120 : 360 } as DOMRect;
  });
  render(<CategoryRail value="scarves" onChange={() => {}} />);
  expect(screen.getByRole('group', { name: 'التصنيفات' }).scrollLeft).toBe(-200);
  rect.mockRestore();
});

it('returns the row to its start when the category is cleared', () => {
  const { rerender } = render(<CategoryRail value="scarves" onChange={() => {}} />);
  const row = screen.getByRole('group', { name: 'التصنيفات' });
  row.scrollLeft = -200;
  rerender(<CategoryRail value="all" onChange={() => {}} />);
  expect(row.scrollLeft).toBe(0);
});

it('keeps the chosen category, and one reached with the keyboard, clear of the pinned drawer button', () => {
  // Right to left: the pinned button covers the last 100px on the right of a 360px row.
  const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
  const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const isTile = this.hasAttribute('aria-pressed');
    return { left: isTile ? 220 : 0, right: isTile ? 300 : 360 } as DOMRect;
  });
  render(<CategoryRail value="shirts" onChange={() => {}} />);
  const row = screen.getByRole('group', { name: 'التصنيفات' });
  expect(row.scrollLeft).toBe(40);

  row.scrollLeft = 0;
  screen.getByRole('button', { name: 'التصنيفات' }).focus();
  expect(row.scrollLeft).toBe(0);
  screen.getByRole('button', { name: CATEGORY_SPECS.bags.labelAr }).focus();
  expect(row.scrollLeft).toBe(40);
  rect.mockRestore();
  width.mockRestore();
});
