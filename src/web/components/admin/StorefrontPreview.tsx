import { useState } from 'react';
import { Check, ChevronDown, Heart, Palette, Search } from 'lucide-react';
import { CategoryArt } from '@web/components/listings/category-art';
import { Card, Money } from '@web/components/ui';

const palettes = [
  { name: 'زيتوني', brand: 'var(--color-brand)', canvas: 'var(--color-canvas)', tint: 'var(--color-brand-soft)' },
  { name: 'عنّابي', brand: '#612437', canvas: '#fffaf7', tint: '#f5e8e9' },
  { name: 'نيلي', brand: '#303963', canvas: '#fafaff', tint: '#e9ecf9' },
];

export function StorefrontPreview() {
  const [palette, select] = useState(palettes[0]!);
  return (
    <Card aria-labelledby="preview-title">
      <details>
        <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          <h2 id="preview-title" className="flex min-h-11 items-center gap-related text-subhead font-semibold text-ink">
            <Palette aria-hidden className="size-5 shrink-0 text-brand" />
            معاينة ألوان المتجر
            <ChevronDown aria-hidden className="ms-auto size-5 shrink-0 transition-transform duration-200 in-open:rotate-180" />
          </h2>
        </summary>
        <div className="space-y-group pt-related">
          <p className="text-caption text-ink-muted">معاينة خاصة بك فقط. يبقى المتجر باللون الزيتوني للزوّار.</p>
          <div role="group" aria-label="ألوان المعاينة" className="flex flex-wrap gap-related">
            {palettes.map(option => (
              <button key={option.name} type="button" aria-pressed={palette === option} onClick={() => select(option)}
                className="flex min-h-11 items-center gap-tight rounded-full border border-line-strong px-2 text-caption aria-pressed:border-brand aria-pressed:bg-brand-soft">
                <span className="grid size-5 place-items-center rounded-full text-white" style={{ background: option.brand }}>
                  {palette === option && <Check aria-hidden className="size-4" />}
                </span>
                {option.name}
              </button>
            ))}
          </div>
          <Sample palette={palette} />
        </div>
      </details>
    </Card>
  );
}

function Sample({ palette }: { palette: typeof palettes[number] }) {
  return (
    <div role="img" aria-label={`نموذج المتجر باللون ${palette.name}`} className="mx-auto max-w-sm overflow-hidden rounded-tile border border-line"
      style={{ background: palette.canvas, color: palette.brand }}>
      <div className="flex flex-wrap items-center justify-between gap-related p-group font-bold" style={{ background: palette.brand, color: palette.canvas }}>
        سوق جنين
        <span aria-hidden className="flex gap-group"><Heart className="size-5" /><Search className="size-5" /></span>
      </div>
      <div className="flex flex-wrap gap-related p-related">
        {(['dresses', 'bags'] as const).map((category, index) => (
          <div key={category} className="min-w-[min(100%,6rem)] flex-1 rounded-control bg-surface p-related shadow-card">
            <div className="grid place-items-center rounded-lg py-group" style={{ background: palette.tint }}>
              <CategoryArt category={category} className="h-20" />
            </div>
            <p className="mt-related text-caption text-ink">{index ? 'حقيبة يد' : 'فستان سهرة'}</p>
            <Money agorot={index ? 8000 : 17000} />
          </div>
        ))}
      </div>
    </div>
  );
}
