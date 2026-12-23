import { describe, expect, it } from 'vitest';
import { cn } from '@web/lib/cn';

describe('cn class merging', () => {
  it('keeps a design-token text size next to a text colour', () => {
    expect(cn('text-subhead text-ink')).toBe('text-subhead text-ink');
    expect(cn('text-caption font-medium text-danger')).toBe('text-caption font-medium text-danger');
  });

  it('lets a later class override an earlier one of the same kind', () => {
    expect(cn('h-11 rounded-control', 'h-12 rounded-full')).toBe('h-12 rounded-full');
    expect(cn('text-body', 'text-heading')).toBe('text-heading');
    expect(cn('text-ink', 'text-brand')).toBe('text-brand');
  });
});
