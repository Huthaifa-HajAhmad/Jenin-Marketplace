// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS } from '../../src/domain/listings/rules';
import { CategoryRail } from '../../src/web/components/listings/CategoryRail';

afterEach(cleanup);

const trigger = () => screen.getByRole('button', { name: 'التصنيفات' });
const rail = () => screen.getByRole('group', { name: 'التصنيفات' });

function openSheet() {
  trigger().focus();
  fireEvent.click(trigger());
  return screen.getByRole('dialog', { name: 'التصنيفات' });
}

function Browse({ onChange }: { onChange: (category: string) => void }) {
  const [category, setCategory] = useState('bags');
  return <CategoryRail value={category} onChange={(next) => { onChange(next); setCategory(next); }} />;
}

it('opens a panel with all 12 illustrated categories and marks the chosen one', () => {
  render(<CategoryRail value="bags" onChange={() => {}} />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  const choices = within(openSheet()).getAllByRole('button').filter((button) => button.hasAttribute('aria-pressed'));

  expect(choices).toHaveLength(12);
  expect(choices.map((button) => button.textContent)).toEqual(ALLOWED_CATEGORIES.map((id) => CATEGORY_SPECS[id].labelAr));
  for (const button of choices) expect(button.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument();
  expect(choices.filter((button) => button.getAttribute('aria-pressed') === 'true').map((button) => button.textContent)).toEqual([
    CATEGORY_SPECS.bags.labelAr,
  ]);
});

it('filters with one tap, closes by itself and gives focus back to the button', async () => {
  const onChange = vi.fn();
  render(<Browse onChange={onChange} />);

  fireEvent.click(within(openSheet()).getByRole('button', { name: CATEGORY_SPECS.shoes.labelAr }));

  expect(onChange.mock.calls).toEqual([['shoes']]);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await waitFor(() => expect(trigger()).toHaveFocus());
  expect(within(rail()).getByRole('button', { name: CATEGORY_SPECS.shoes.labelAr })).toHaveAttribute('aria-pressed', 'true');
});

it('closes without changing the filter when the shopper presses Escape', async () => {
  const onChange = vi.fn();
  render(<Browse onChange={onChange} />);

  fireEvent.keyDown(openSheet(), { key: 'Escape' });

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await waitFor(() => expect(trigger()).toHaveFocus());
  expect(onChange).not.toHaveBeenCalled();
});

it('puts the drawer button first in the category row', () => {
  render(<CategoryRail value="all" onChange={() => {}} />);
  expect(within(rail()).getAllByRole('button')[0]).toBe(trigger());
  expect(trigger()).toHaveTextContent('التصنيفات');
  expect(screen.queryByRole('button', { name: 'إلغاء التصنيف' })).not.toBeInTheDocument();
});

it('clears the category with one tap in the row and keeps the keyboard focus there', () => {
  const onChange = vi.fn();
  render(<Browse onChange={onChange} />);
  fireEvent.click(within(rail()).getByRole('button', { name: 'إلغاء التصنيف' }));
  expect(onChange.mock.calls).toEqual([['all']]);
  expect(screen.queryByRole('button', { name: 'إلغاء التصنيف' })).not.toBeInTheDocument();
  expect(trigger()).toHaveFocus();
});
