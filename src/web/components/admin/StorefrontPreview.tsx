import { useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { StorefrontTheme } from '@shared/contracts/storefront-theme';
import { palettes } from '@shared/storefront-palettes';
import { ThemeContext } from '@web/components/StorefrontTheme';
import { ErrorBanner, NoticeBanner } from './Banners';
import { apiFetch } from '@web/lib/http';
import type { fetchMe } from '@web/lib/auth-api';
import { queryKeys } from '@web/lib/query-keys';
import { Check, ChevronDown, Heart, Palette, Search } from 'lucide-react';
import { CategoryArt } from '@web/components/listings/category-art';
import { Button, Card, Money } from '@web/components/ui';

function usePublishTheme() {
  const qc = useQueryClient();
  const { setPreview } = useContext(ThemeContext);
  return useMutation({
    mutationFn: (theme: StorefrontTheme) => apiFetch<{ theme: StorefrontTheme }>('/api/admin/settings/theme', {
      method: 'PUT', body: JSON.stringify({ theme }),
    }),
    onSuccess: async ({ theme }) => {
      await qc.cancelQueries({ queryKey: queryKeys.me() });
      qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), current => current && { ...current, theme });
      setPreview(null);
    },
  });
}

export function StorefrontPreview() {
  const { live, preview, setPreview } = useContext(ThemeContext);
  const [palette, select] = useState(palettes.find(p => p.id === (preview ?? live)) ?? palettes[0]);
  const navigate = useNavigate();
  const publish = usePublishTheme();
  const { hash, key } = useLocation();
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (hash !== '#storefront-preview' || !panel.current) return;
    panel.current.open = true;
    panel.current.scrollIntoView?.({ block: 'center' });
  }, [hash, key]);
  return (
    <Card id="storefront-preview" aria-labelledby="preview-title">
      <details ref={panel}>
        <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          <h2 id="preview-title" className="flex min-h-11 items-center gap-related text-subhead font-semibold text-ink">
            <Palette aria-hidden className="size-5 shrink-0 text-brand" />
            معاينة ألوان المتجر
            <ChevronDown aria-hidden className="ms-auto size-5 shrink-0 transition-transform duration-200 in-open:rotate-180" />
          </h2>
        </summary>
        <div className="space-y-group pt-related">
          <p className="text-caption text-ink-muted">اللون الحالي للجميع: {palettes.find(p => p.id === live)?.name}. المعاينة خاصة بك في هذه الصفحة وتستمر أثناء التصفّح.</p>
          <div role="group" aria-label="ألوان المعاينة" className="flex flex-wrap gap-related">
            {palettes.map(option => (
              <button key={option.id} type="button" disabled={publish.isPending} aria-pressed={palette === option}
                onClick={() => { publish.reset(); select(option); }}
                className="flex min-h-11 items-center gap-tight rounded-full border border-line-strong px-2 text-caption aria-pressed:border-brand aria-pressed:bg-brand-soft">
                <span className="grid size-5 place-items-center rounded-full text-white" style={{ background: option.brand }}>
                  {palette === option && <Check aria-hidden className="size-4" />}
                </span>
                {option.name}
              </button>
            ))}
          </div>
          <Sample palette={palette} />
          <div className="flex flex-wrap gap-related">
            <Button variant="secondary" disabled={publish.isPending} onClick={() => { setPreview(palette.id === live ? null : palette.id); navigate('/'); }}>معاينة المتجر</Button>
            <Button disabled={publish.isPending || palette.id === live} onClick={() => publish.mutate(palette.id)}>تطبيق على الجميع</Button>
          </div>
          {publish.isSuccess && <NoticeBanner>تم تطبيق ألوان المتجر: {palette.name}</NoticeBanner>}
          <ErrorBanner message={publish.error?.message} />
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
