import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Search, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS } from '@domain/listings/rules';
import { formatShekels, parseShekelsToAgorot } from '@shared/arabic/normalize';
import {
  checkSavedSearchApi,
  createSavedSearchApi,
  deleteSavedSearchApi,
  fetchSavedSearches,
  toggleSavedSearchApi,
} from '@web/lib/notification-api';

interface SavedSearchesSectionProps {
  initialQuery: string;
}

export function SavedSearchesSection({ initialQuery }: SavedSearchesSectionProps) {
  const qc = useQueryClient();
  const [labelAr, setLabelAr] = useState(initialQuery);
  const [queryText, setQueryText] = useState(initialQuery);
  const [category, setCategory] = useState('all');
  const [area, setArea] = useState('');
  const [maxPriceInput, setMaxPriceInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialQuery) {
      setQueryText(initialQuery);
      setLabelAr((prev) => prev || initialQuery);
    }
  }, [initialQuery]);

  const { data, isLoading } = useQuery({
    queryKey: ['saved-searches'],
    queryFn: fetchSavedSearches,
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const maxPriceAgorot = maxPriceInput.trim() ? parseShekelsToAgorot(maxPriceInput) : null;
      if (maxPriceInput.trim() && (maxPriceAgorot === null || maxPriceAgorot < 100)) {
        throw new Error('يرجى إدخال حد أعلى للسعر بشكل صحيح بالشيكل.');
      }
      return createSavedSearchApi({
        labelAr: labelAr.trim() || queryText.trim() || undefined,
        queryText: queryText.trim() || undefined,
        category: category !== 'all' ? category : undefined,
        area: area.trim() || undefined,
        maxPriceAgorot: maxPriceAgorot ?? undefined,
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('تم حفظ البحث بنجاح (يشمل إعلانات البيع فقط ويستثني التبرعات الخاصة).');
      setLabelAr('');
      setQueryText('');
      setArea('');
      setMaxPriceInput('');
      setCategory('all');
      qc.invalidateQueries({ queryKey: ['saved-searches'] });
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg((err as Error).message);
    },
  });

  const checkMutation = useMutation({
    mutationFn: (id: string) => checkSavedSearchApi(id),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(
        res.newMatchesCount > 0
          ? `تم العثور على ${res.newMatchesCount} تطابق جديد وإضافته للإشعارات.`
          : 'لا توجد تطابقات جديدة حالياً.',
      );
      qc.invalidateQueries({ queryKey: ['saved-searches'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => setErrorMsg((err as Error).message),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      toggleSavedSearchApi(id, isActive),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['saved-searches'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteSavedSearchApi(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['saved-searches'] }),
  });

  const searches = data?.items ?? [];

  return (
    <section className="rounded-2xl border border-[#d7dfd9] bg-white p-5 shadow-xs space-y-4">
      <div className="flex items-center gap-2">
        <Search className="h-5 w-5 text-[#24553c]" />
        <h2 className="text-lg font-bold text-[#1c2b23]">عمليات البحث المحفوظة</h2>
      </div>
      <p className="text-xs text-[#4c5750]">
        احفظ بحثك الخاص لتصلك تنبيهات عند توفر قطع بيع مطابقة (التبرعات الخاصة مستثناة دائماً).
      </p>

      <form
        className="grid gap-3 rounded-xl border border-[#e4eae6] bg-[#f8faf9] p-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          createMutation.mutate();
        }}
      >
        <label className="space-y-1 text-xs font-medium text-[#1c2b23]">
          <span>كلمات البحث</span>
          <input
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="مثال: جاكيت شتوي، بنطال جينز..."
            className="w-full rounded-xl border border-[#d7dfd9] bg-white px-3 py-2 text-sm"
          />
        </label>

        <label className="space-y-1 text-xs font-medium text-[#1c2b23]">
          <span>اسم مختصر للبحث</span>
          <input
            type="text"
            value={labelAr}
            onChange={(e) => setLabelAr(e.target.value)}
            placeholder="مثال: جواكيت مقاس L"
            className="w-full rounded-xl border border-[#d7dfd9] bg-white px-3 py-2 text-sm"
          />
        </label>

        <label className="space-y-1 text-xs font-medium text-[#1c2b23]">
          <span>التصنيف</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-xl border border-[#d7dfd9] bg-white px-3 py-2 text-sm"
          >
            <option value="all">جميع التصنيفات</option>
            {ALLOWED_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_SPECS[cat].labelAr}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-xs font-medium text-[#1c2b23]">
            <span>المنطقة</span>
            <input
              type="text"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              placeholder="جنين"
              className="w-full rounded-xl border border-[#d7dfd9] bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-[#1c2b23]">
            <span>السعر الأقصى (₪)</span>
            <input
              type="text"
              inputMode="decimal"
              value={maxPriceInput}
              onChange={(e) => setMaxPriceInput(e.target.value)}
              placeholder="150"
              className="w-full rounded-xl border border-[#d7dfd9] bg-white px-3 py-2 text-sm"
            />
          </label>
        </div>

        <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="rounded-xl bg-[#24553c] px-4 py-2 text-sm font-medium text-white hover:bg-[#1e4631] disabled:opacity-50"
          >
            حفظ البحث للتنبيهات
          </button>
          {notice && <span className="text-xs text-[#1e4631]">{notice}</span>}
          {errorMsg && <span className="text-xs text-[#991b1b]">{errorMsg}</span>}
        </div>
      </form>

      {isLoading ? (
        <p className="text-sm text-[#4c5750]">جاري تحميل عمليات البحث المحفوظة...</p>
      ) : searches.length === 0 ? (
        <p className="text-sm text-[#4c5750]">لا توجد عمليات بحث محفوظة بعد.</p>
      ) : (
        <ul className="space-y-3">
          {searches.map((s) => (
            <li key={s.id} className="rounded-xl border border-[#e4eae6] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[#1c2b23]">{s.labelAr}</p>
                  <p className="text-xs text-[#647068]">
                    {[
                      s.queryText ? `الكلمات: ${s.queryText}` : null,
                      s.area ? `المنطقة: ${s.area}` : null,
                      s.maxPriceAgorot ? `حتى ${formatShekels(s.maxPriceAgorot)}` : null,
                    ]
                      .filter(Boolean)
                      .join(' • ') || 'فلتر محفوظ'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => checkMutation.mutate(s.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#d7dfd9] px-2.5 py-1 text-xs font-medium text-[#24553c] hover:bg-[#e6f0ea]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>فحص التطابقات</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleMutation.mutate({ id: s.id, isActive: !s.isActive })}
                    className="rounded-lg border border-[#d7dfd9] px-2.5 py-1 text-xs text-[#4c5750] hover:bg-[#f4f7f5]"
                  >
                    {s.isActive ? 'إيقاف مؤقت' : 'تفعيل'}
                  </button>
                  <button
                    type="button"
                    aria-label="حذف البحث المحفوظ"
                    onClick={() => deleteMutation.mutate(s.id)}
                    className="rounded-lg p-1.5 text-[#991b1b] hover:bg-[#fef2f2]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {s.recentMatches.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {s.recentMatches.map((m) => (
                    <Link
                      key={m.listingId}
                      to={`/items/${m.listingId}`}
                      className="rounded-lg bg-[#e6f0ea] px-2.5 py-1 text-xs font-medium text-[#1e4631] hover:underline"
                    >
                      {m.titleAr} ({formatShekels(m.priceAgorot)})
                    </Link>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
