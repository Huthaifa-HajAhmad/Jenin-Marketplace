// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FadeInImage } from '../../src/web/components/ui/FadeInImage';

describe('FadeInImage', () => {
  afterEach(cleanup);

  it('shows the fallback instead of an invisible image when the file fails to load', () => {
    render(<FadeInImage src="/missing.webp" alt="جاكيت" fallback={<span>لا توجد صورة</span>} />);
    fireEvent.error(screen.getByRole('img', { name: 'جاكيت' }));
    expect(screen.queryByRole('img', { name: 'جاكيت' })).not.toBeInTheDocument();
    expect(screen.getByText('لا توجد صورة')).toBeInTheDocument();
  });

  it('fades in again when it is given a new photo', () => {
    const { rerender } = render(<FadeInImage src="/a.webp" alt="جاكيت" />);
    fireEvent.load(screen.getByRole('img'));
    expect(screen.getByRole('img')).toHaveClass('opacity-100');

    rerender(<FadeInImage src="/b.webp" alt="جاكيت" />);
    expect(screen.getByRole('img')).toHaveClass('opacity-0');
  });
});
