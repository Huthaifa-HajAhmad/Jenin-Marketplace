import { fireEvent } from '@testing-library/react';

/** Opens a custom `<Select>` combobox and clicks the option matching `value`. */
export function pickSelectOption(combobox: HTMLElement, value: string): void {
  if (combobox.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(combobox);
  }
  const listId = combobox.getAttribute('aria-controls');
  const list = listId ? document.getElementById(listId) : null;
  if (!list) throw new Error('Select listbox element not found.');
  const option = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]')).find(
    (el) => el.getAttribute('data-value') === String(value),
  );
  if (!option) throw new Error(`Select option with value "${value}" not found.`);
  fireEvent.click(option);
}
