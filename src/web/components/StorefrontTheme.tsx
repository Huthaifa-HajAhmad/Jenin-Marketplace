import { createContext, useLayoutEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { StorefrontTheme } from '@shared/contracts/storefront-theme';
import { palettes } from '@shared/storefront-palettes';
import { Button } from '@web/components/ui/Button';

type ThemeState = {
  live: StorefrontTheme;
  preview: StorefrontTheme | null;
  setPreview: (id: StorefrontTheme | null) => void;
};

export const ThemeContext = createContext<ThemeState>({ live: 'olive', preview: null, setPreview: () => {} });

export function useStorefrontTheme(saved?: StorefrontTheme, adminId?: string): ThemeState {
  const live = saved ?? palettes.find(p => p.id === document.documentElement.dataset.storefront)?.id ?? 'olive';
  const [selection, select] = useState<{ owner: string; id: StorefrontTheme } | null>(null);
  const preview = selection?.owner === adminId ? selection?.id ?? null : null;
  const palette = palettes.find(p => p.id === (preview ?? live)) ?? palettes[0];
  useLayoutEffect(() => {
    if (selection && selection.owner !== adminId) select(null);
  }, [selection, adminId]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    root.dataset.palette = palette.id;
    root.style.setProperty('--store-brand', palette.brand);
    root.style.setProperty('--store-canvas', palette.canvas);
    root.style.setProperty('--store-tint', palette.tint);
    if (meta) meta.content = palette.brand;
    return () => {
      delete root.dataset.palette;
      for (const name of ['brand', 'canvas', 'tint']) root.style.removeProperty('--store-' + name);
      if (meta) meta.content = palettes[0].brand;
    };
  }, [palette]);
  return { live, preview, setPreview: id => select(id && adminId ? { owner: adminId, id } : null) };
}

export function PreviewBar({ preview, setPreview }: ThemeState) {
  if (!preview) return null;
  return (
    <aside aria-label="معاينة المتجر" className="flex flex-wrap items-center justify-center gap-x-group bg-brand-soft px-shell text-caption text-brand">
      <span>معاينة خاصة · {palettes.find(p => p.id === preview)?.name}</span>
      <Link className="inline-flex min-h-11 items-center underline" to="/admin?tab=team#storefront-preview">إعدادات الألوان</Link>
      <Button variant="ghost" size="sm" onClick={() => setPreview(null)}>إنهاء المعاينة</Button>
    </aside>
  );
}
