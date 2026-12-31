import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/*
 * tailwind-merge only knows Tailwind's built-in names. Without this list it would
 * read "text-subhead" (a size from index.css) as a colour and drop it next to "text-ink".
 * Keep these lists in step with the @theme tokens in src/web/index.css.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['display', 'title', 'heading', 'subhead', 'body', 'caption', 'micro'],
      radius: ['control', 'tile', 'card'],
      shadow: ['card', 'raised', 'dock', 'segment'],
      spacing: [
        'tight', 'related', 'group', 'cluster',
        'section', 'section-lg', 'region',
        'shell', 'card-pad', 'tile-pad', 'inset-pad',
      ],
    },
  },
});

/**
 * Joins class names and lets a later Tailwind class override an earlier one
 * that sets the same property (for example "px-4" then "px-2" keeps only "px-2").
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
