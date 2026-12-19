import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Camera, CheckCircle2, Lock, Upload } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ALLOWED_CATEGORIES,
  CATEGORY_SPECS,
  CONDITION_GRADES,
  CONDITION_META,
  DEFECT_CODES,
  DEFECT_LABELS_AR,
  MEASUREMENT_META,
  SIZE_TYPES,
  SIZE_TYPE_LABELS_AR,
  type AllowedCategory,
  type ConditionGrade,
  type DefectCode,
  type EditorMode,
  type FulfillmentOption,
  type MeasurementKey,
  type SizeType,
} from '@domain/listings/rules';
import { calculateProceeds, validateMerchantDiscount, type ListingType, type SellerChannel, type ServiceMode } from '@domain/pricing/fees';
import { normalizeDigits, parseShekelsToAgorot } from '@shared/arabic/normalize';
import { Money } from '@web/components/Badges';
import { createListing, fetchMe, uploadGarmentPhoto } from '@web/lib/api';

interface UploadedPhoto {
  photoId: string;
  thumbUrl: string;
}

export function CreateListingPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: meData, isLoading: meLoading } = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const user = meData?.user ?? null;

  const [sellerChannel, setSellerChannel] = useState<SellerChannel>('personal');
  const [editorMode, setEditorMode] = useState<EditorMode>('simple');
  const [listingType, setListingType] = useState<ListingType>('sale');
  const [serviceMode, setServiceMode] = useState<ServiceMode>('self');
  const [category, setCategory] = useState<AllowedCategory>('jackets');
  const [titleAr, setTitleAr] = useState('');
  const [descriptionAr, setDescriptionAr] = useState('');
  const [brand, setBrand] = useState('');
  const [colorAr, setColorAr] = useState('');
  const [sizeLabel, setSizeLabel] = useState('');
  const [sizeType, setSizeType] = useState<SizeType>('letter');
  const [condition, setCondition] = useState<ConditionGrade>('worn_once');
  const [isSealed, setIsSealed] = useState(false);
  const [noKnownDefects, setNoKnownDefects] = useState(true);
  const [defects, setDefects] = useState<DefectCode[]>([]);
  const [defectDetails, setDefectDetails] = useState('');
  const [measurements, setMeasurements] = useState<Partial<Record<MeasurementKey, string>>>({});
  const [priceInput, setPriceInput] = useState('');
  const [regularPriceInput, setRegularPriceInput] = useState('');
  const [estimatedValueInput, setEstimatedValueInput] = useState('');
  const [privateMinInput, setPrivateMinInput] = useState('');
  const [isNegotiable, setIsNegotiable] = useState(false);
  const [fulfillmentOptions, setFulfillmentOptions] = useState<FulfillmentOption[]>(['shop_pickup']);
  const [area, setArea] = useState('جنين');
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [primaryStock, setPrimaryStock] = useState('1');
  const [extraVariants, setExtraVariants] = useState<Array<{ sizeLabel: string; colorAr: string; stock: string }>>([]);

  const spec = CATEGORY_SPECS[category];
  const priceAgorot = listingType === 'donation' ? 0 : (parseShekelsToAgorot(priceInput) ?? 0);
  const regularAgorot = parseShekelsToAgorot(regularPriceInput);
  const estimatedAgorot = parseShekelsToAgorot(estimatedValueInput);
  const privateMinAgorot = parseShekelsToAgorot(privateMinInput);

  const discountPreview =
    listingType === 'sale' && sellerChannel === 'merchant' && regularAgorot && priceAgorot > 0
      ? validateMerchantDiscount(regularAgorot, priceAgorot)
      : null;

  const proceedsPreview = calculateProceeds({
    listingType,
    serviceMode: listingType === 'donation' ? 'self' : serviceMode,
    salePriceAgorot: priceAgorot,
    estimatedValueAgorot: serviceMode === 'managed' ? (estimatedAgorot ?? priceAgorot) : null,
  });

  const submitMutation = useMutation({
    mutationFn: () => {
      const parsedMeasurements: Partial<Record<MeasurementKey, number>> = {};
      for (const [k, raw] of Object.entries(measurements)) {
        if (!raw) continue;
        const n = Number(normalizeDigits(raw));
        if (Number.isFinite(n) && n > 0) {
          parsedMeasurements[k as MeasurementKey] = n;
        }
      }

      return createListing({
        sellerChannel,
        editorMode,
        listingType,
        serviceMode: listingType === 'donation' ? 'self' : serviceMode,
        category,
        titleAr,
        descriptionAr,
        brand: brand.trim() || undefined,
        colorAr,
        sizeLabel,
        sizeType,
        condition,
        isSealed: category === 'socks_sealed' ? isSealed : undefined,
        noKnownDefects,
        defects: noKnownDefects ? [] : defects,
        defectDetails: defectDetails.trim() || undefined,
        measurements: parsedMeasurements,
        priceAgorot,
        regularPriceAgorot: sellerChannel === 'merchant' && listingType === 'sale' ? regularAgorot : null,
        estimatedValueAgorot: serviceMode === 'managed' ? (estimatedAgorot ?? priceAgorot) : null,
        privateMinPriceAgorot: isNegotiable ? privateMinAgorot : null,
        isNegotiable: listingType === 'sale' ? isNegotiable : false,
        fulfillmentOptions,
        area: area.trim() || user?.area || 'جنين',
        photoIds: photos.map((p) => p.photoId),
        variants:
          editorMode === 'advanced'
            ? [
                {
                  sizeLabel,
                  colorAr,
                  physicalStock: Math.max(1, Math.trunc(Number(normalizeDigits(primaryStock)) || 1)),
                },
                ...extraVariants
                  .filter((v) => v.sizeLabel.trim() && v.colorAr.trim())
                  .map((v) => ({
                    sizeLabel: v.sizeLabel.trim(),
                    colorAr: v.colorAr.trim(),
                    physicalStock: Math.max(1, Math.trunc(Number(normalizeDigits(v.stock)) || 1)),
                  })),
              ]
            : undefined,
      });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['listings'] });
      qc.invalidateQueries({ queryKey: ['my-listings'] });
      if (res.moderationStatus === 'active') {
        navigate(`/items/${res.listing.id}`);
      } else {
        navigate('/my-listings');
      }
    },
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setIsUploading(true);
    try {
      const uploaded = await uploadGarmentPhoto(file);
      setPhotos((prev) => [...prev, { photoId: uploaded.photoId, thumbUrl: uploaded.thumbUrl }]);
    } catch (err) {
      setUploadError((err as Error).message);
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  if (meLoading) {
    return <p className="text-sm text-[#4c5750]">جاري التحقق من الحساب...</p>;
  }

  if (!user || !user.phoneVerified) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#295b42]/30 bg-[#eaf3ee] p-6 space-y-3">
        <div className="flex items-center gap-2 text-lg font-bold text-[#295b42]">
          <Lock className="h-5 w-5" aria-hidden="true" />
          <span>وثّق رقم هاتفك قبل إضافة قطعة</span>
        </div>
        <p className="m-0 text-sm text-[#1b211d]">
          نشر القطع للبيع أو التبرع يتطلب توثيق رقم الهاتف (<bdi dir="ltr">+970 / +972</bdi>) وتأكيد العمر 18+.
        </p>
        <Link
          to="/auth"
          className="inline-block rounded-xl bg-[#295b42] px-4 py-2.5 text-sm font-semibold text-white no-underline hover:bg-[#1f4733]"
        >
          الانتقال لتوثيق الهاتف
        </Link>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitMutation.mutate();
        }}
        className="space-y-5 rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 sm:p-6 lg:col-span-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4dfd4] pb-4">
          <h1 className="m-0 text-xl font-bold text-[#1b211d]">إضافة قطعة جديدة</h1>
          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setEditorMode('simple')}
              className={`rounded-lg px-3 py-1.5 font-medium ${
                editorMode === 'simple'
                  ? 'bg-[#1b211d] text-white'
                  : 'border border-[#e4dfd4] text-[#4c5750]'
              }`}
            >
              الوضع البسيط
            </button>
            <button
              type="button"
              onClick={() => setEditorMode('advanced')}
              className={`rounded-lg px-3 py-1.5 font-medium ${
                editorMode === 'advanced'
                  ? 'bg-[#1b211d] text-white'
                  : 'border border-[#e4dfd4] text-[#4c5750]'
              }`}
            >
              الوضع المتقدم
            </button>
          </div>
        </div>

        {user.isApprovedMerchant && (
          <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 space-y-2">
            <div className="text-xs font-bold text-[#1b211d]">نوع النشر لهذه القطعة (قواعد منفصلة):</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSellerChannel('personal')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  sellerChannel === 'personal'
                    ? 'bg-[#295b42] text-white'
                    : 'border border-[#c9c1b0] bg-[#ffffff] text-[#1b211d]'
                }`}
              >
                ملابسي الشخصية (قواعد الأفراد)
              </button>
              <button
                type="button"
                onClick={() => setSellerChannel('merchant')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  sellerChannel === 'merchant'
                    ? 'bg-[#b4532e] text-white'
                    : 'border border-[#c9c1b0] bg-[#ffffff] text-[#1b211d]'
                }`}
              >
                مخزون المحل ({user.shopName ?? 'تاجر'}) — خصم ١٥٪+
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-sm font-medium">الغرض</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setListingType('sale')}
                className={`flex-1 rounded-xl py-2 text-sm font-semibold ${
                  listingType === 'sale'
                    ? 'bg-[#295b42] text-white'
                    : 'border border-[#c9c1b0] bg-[#faf8f4] text-[#4c5750]'
                }`}
              >
                للبيع
              </button>
              <button
                type="button"
                onClick={() => {
                  setListingType('donation');
                  setServiceMode('self');
                }}
                className={`flex-1 rounded-xl py-2 text-sm font-semibold ${
                  listingType === 'donation'
                    ? 'bg-[#6b4e71] text-white'
                    : 'border border-[#c9c1b0] bg-[#faf8f4] text-[#4c5750]'
                }`}
              >
                للتبرع (مجاناً)
              </button>
            </div>
          </div>

          {listingType === 'sale' && (
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">طريقة البيع</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setServiceMode('self')}
                  className={`flex-1 rounded-xl py-2 text-xs sm:text-sm font-semibold ${
                    serviceMode === 'self'
                      ? 'bg-[#1b211d] text-white'
                      : 'border border-[#c9c1b0] bg-[#faf8f4] text-[#4c5750]'
                  }`}
                >
                  بيع بنفسك (٥٪)
                </button>
                <button
                  type="button"
                  onClick={() => setServiceMode('managed')}
                  className={`flex-1 rounded-xl py-2 text-xs sm:text-sm font-semibold ${
                    serviceMode === 'managed'
                      ? 'bg-[#295b42] text-white'
                      : 'border border-[#c9c1b0] bg-[#faf8f4] text-[#4c5750]'
                  }`}
                >
                  خلّيها علينا (٢٠٪)
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">التصنيف</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as AllowedCategory)}
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2.5 text-sm"
            >
              {ALLOWED_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_SPECS[c].labelAr}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-sm">
            <span className="font-medium">حالة القطعة</span>
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as ConditionGrade)}
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2.5 text-sm"
            >
              {CONDITION_GRADES.map((g) => (
                <option key={g} value={g}>
                  {CONDITION_META[g].ar} — {CONDITION_META[g].descriptionAr}
                </option>
              ))}
            </select>
          </label>
        </div>

        {category === 'socks_sealed' && (
          <label className="flex items-center gap-2 rounded-xl border border-[#295b42]/30 bg-[#eaf3ee] p-3 text-xs font-medium text-[#1b211d]">
            <input
              type="checkbox"
              checked={isSealed}
              onChange={(e) => setIsSealed(e.target.checked)}
              className="h-4 w-4 accent-[#295b42]"
            />
            <span>أؤكد أن الجوارب / القطعة جديدة مع التاغ ومغلفة بالكامل (شرط القبول).</span>
          </label>
        )}

        <label className="block space-y-1 text-sm">
          <span className="font-medium">عنوان القطعة</span>
          <input
            type="text"
            required
            value={titleAr}
            onChange={(e) => setTitleAr(e.target.value)}
            placeholder="مثال: جاكيت صوف شتوي أو فستان سهرة مقاس وسط"
            className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3.5 py-2.5 text-sm"
          />
        </label>

        <label className="block space-y-1 text-sm">
          <span className="font-medium">الوصف الدقيق للقطعة</span>
          <textarea
            rows={3}
            required
            value={descriptionAr}
            onChange={(e) => setDescriptionAr(e.target.value)}
            placeholder="اذكر القماش، الاستعمال الفعلي، وأي تفاصيل تهم المشتري..."
            className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] p-3 text-sm"
          />
        </label>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="space-y-1 text-sm">
            <span className="font-medium">اللون</span>
            <input
              type="text"
              required
              value={colorAr}
              onChange={(e) => setColorAr(e.target.value)}
              placeholder="أسود، أزرق..."
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm"
            />
          </label>

          <label className="space-y-1 text-sm">
            <span className="font-medium">المقاس</span>
            <input
              type="text"
              required
              value={sizeLabel}
              onChange={(e) => setSizeLabel(e.target.value)}
              placeholder="M أو 40 أو فري سايز"
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm"
            />
          </label>

          <label className="space-y-1 text-sm">
            <span className="font-medium">نظام المقاس</span>
            <select
              value={sizeType}
              onChange={(e) => setSizeType(e.target.value as SizeType)}
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm"
            >
              {SIZE_TYPES.map((st) => (
                <option key={st} value={st}>
                  {SIZE_TYPE_LABELS_AR[st]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {editorMode === 'advanced' && (
          <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-[#1b211d]">الكمية والمقاسات المتعددة (اختياري)</span>
              <button
                type="button"
                onClick={() => setExtraVariants((prev) => [...prev, { sizeLabel: '', colorAr, stock: '1' }])}
                className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1 text-xs font-semibold text-[#1b211d]"
              >
                + إضافة مقاس آخر
              </button>
            </div>
            <label className="block space-y-1 text-xs max-w-[160px]">
              <span className="font-medium text-[#4c5750]">كمية المقاس الأساسي</span>
              <input
                type="text"
                inputMode="numeric"
                value={primaryStock}
                onChange={(e) => setPrimaryStock(e.target.value)}
                className="w-full rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-sm"
              />
            </label>
            {extraVariants.map((ev, idx) => (
              <div key={idx} className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={ev.sizeLabel}
                  onChange={(e) =>
                    setExtraVariants((prev) => prev.map((x, i) => (i === idx ? { ...x, sizeLabel: e.target.value } : x)))
                  }
                  placeholder="المقاس (مثال: L)"
                  className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={ev.colorAr}
                  onChange={(e) =>
                    setExtraVariants((prev) => prev.map((x, i) => (i === idx ? { ...x, colorAr: e.target.value } : x)))
                  }
                  placeholder="اللون"
                  className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={ev.stock}
                  onChange={(e) =>
                    setExtraVariants((prev) => prev.map((x, i) => (i === idx ? { ...x, stock: e.target.value } : x)))
                  }
                  placeholder="الكمية"
                  className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                />
              </div>
            ))}
          </div>
        )}

        {(spec.requiredMeasurements.length > 0 || editorMode === 'advanced') && (
          <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4 space-y-3">
            <div className="text-sm font-bold text-[#1b211d]">القياسات بالسنتيمتر</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[...spec.requiredMeasurements, ...(editorMode === 'advanced' ? spec.optionalMeasurements : [])].map(
                (key) => {
                  const meta = MEASUREMENT_META[key];
                  const isRequired = spec.requiredMeasurements.includes(key);
                  return (
                    <label key={key} className="space-y-1 text-xs">
                      <span className="font-medium text-[#1b211d]">
                        {meta.labelAr} {isRequired ? '(مطلوب)' : '(اختياري)'}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        required={isRequired}
                        value={measurements[key] ?? ''}
                        onChange={(e) => setMeasurements((prev) => ({ ...prev, [key]: e.target.value }))}
                        placeholder={meta.unit === 'size' ? '42' : 'بالسم (مثال: 52)'}
                        className="w-full rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-3 py-2 text-sm"
                      />
                      {meta.guideAr && <span className="block text-[11px] text-[#4c5750]">{meta.guideAr}</span>}
                    </label>
                  );
                },
              )}
            </div>
          </div>
        )}

        <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4 space-y-3">
          <div className="text-sm font-bold text-[#1b211d]">العيوب الظاهرة</div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={noKnownDefects}
              onChange={(e) => {
                setNoKnownDefects(e.target.checked);
                if (e.target.checked) setDefects([]);
              }}
              className="h-4 w-4 accent-[#295b42]"
            />
            <span>لا يوجد عيوب معروفة</span>
          </label>
          {!noKnownDefects && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                {DEFECT_CODES.map((code) => {
                  const checked = defects.includes(code);
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() =>
                        setDefects((prev) =>
                          checked ? prev.filter((x) => x !== code) : [...prev, code],
                        )
                      }
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                        checked
                          ? 'bg-[#b4532e] text-white'
                          : 'border border-[#c9c1b0] bg-[#ffffff] text-[#1b211d]'
                      }`}
                    >
                      {DEFECT_LABELS_AR[code]}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={defectDetails}
                onChange={(e) => setDefectDetails(e.target.value)}
                placeholder="اشرح مكان العيب وأرفق صورة واضحة له..."
                className="w-full rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-3 py-2 text-xs"
              />
            </div>
          )}
        </div>

        {listingType === 'sale' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {sellerChannel === 'merchant' && (
              <label className="space-y-1 text-sm">
                <span className="font-medium">السعر الأصلي في المحل (₪)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={regularPriceInput}
                  onChange={(e) => setRegularPriceInput(e.target.value)}
                  placeholder="مثال: 200"
                  className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2.5 text-sm"
                />
              </label>
            )}

            <label className="space-y-1 text-sm">
              <span className="font-medium">
                {sellerChannel === 'merchant' ? 'سعر العرض بعد الخصم (₪)' : 'سعر البيع المطلوب (₪)'}
              </span>
              <input
                type="text"
                inputMode="decimal"
                required
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                placeholder="مثال: 170"
                className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2.5 text-sm"
              />
            </label>

            {serviceMode === 'managed' && (
              <label className="space-y-1 text-sm">
                <span className="font-medium">القيمة التقديرية للقطعة (₪، الحد الأدنى ₪30)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={estimatedValueInput}
                  onChange={(e) => setEstimatedValueInput(e.target.value)}
                  placeholder="اتركه فارغاً لاستخدام سعر البيع"
                  className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2.5 text-sm"
                />
              </label>
            )}

            <div className="space-y-2 sm:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isNegotiable}
                  onChange={(e) => setIsNegotiable(e.target.checked)}
                  className="h-4 w-4 accent-[#295b42]"
                />
                <span>السماح بتقديم عروض سعرية (تفاوض)</span>
              </label>
              {isNegotiable && editorMode === 'advanced' && (
                <label className="block space-y-1 text-xs">
                  <span className="font-medium text-[#4c5750]">أدنى سعر مقبول (خاص بك ولا يظهر للمشترين)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={privateMinInput}
                    onChange={(e) => setPrivateMinInput(e.target.value)}
                    placeholder="مثال: 150"
                    className="w-full max-w-xs rounded-lg border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm"
                  />
                </label>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">العلامة التجارية (اختياري)</span>
            <input
              type="text"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="Zara, Mango, محلي..."
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">المنطقة</span>
            <input
              type="text"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm"
            />
          </label>
        </div>

        <div className="space-y-2">
          <span className="block text-sm font-medium">طرق التسليم المتاحة</span>
          <div className="flex flex-wrap gap-3 text-sm">
            {(
              [
                { id: 'shop_pickup', label: 'استلام من المحل في جنين' },
                { id: 'courier_delivery', label: 'توصيل عبر شركة معتمدة' },
              ] as const
            ).map((opt) => {
              const active = fulfillmentOptions.includes(opt.id);
              return (
                <label key={opt.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() =>
                      setFulfillmentOptions((prev) =>
                        active ? prev.filter((x) => x !== opt.id) : [...prev, opt.id],
                      )
                    }
                    className="h-4 w-4 accent-[#295b42]"
                  />
                  <span>{opt.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-[#1b211d]">
              <Camera className="h-4 w-4 text-[#295b42]" aria-hidden="true" />
              <span>صور القطعة الحقيقية (يُحذف الموقع الجغرافي تلقائياً)</span>
            </div>
            <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[#1b211d] px-3 py-1.5 text-xs font-semibold text-white">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isUploading ? 'جاري المعالجة...' : 'رفع صورة'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>
          {uploadError && <p className="m-0 text-xs text-(--accent-terracotta)">{uploadError}</p>}
          {photos.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {photos.map((p) => (
                <img
                  key={p.photoId}
                  src={p.thumbUrl}
                  alt="صورة مرفوعة"
                  className="h-20 w-20 rounded-xl border border-[#e4dfd4] object-cover"
                />
              ))}
            </div>
          )}
        </div>

        {submitMutation.isError && (
          <div className="flex items-center gap-2 rounded-xl bg-[#fceee8] p-3.5 text-xs text-(--accent-terracotta)">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{(submitMutation.error as Error).message}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitMutation.isPending || photos.length === 0}
          className="w-full rounded-xl bg-[#295b42] py-3 text-sm font-bold text-white hover:bg-[#1f4733] disabled:opacity-50"
        >
          {submitMutation.isPending ? 'جاري الحفظ...' : 'نشر القطعة'}
        </button>
      </form>

      <aside className="space-y-4 lg:col-span-4">
        <div className="sticky top-20 rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-4">
          <h2 className="m-0 text-base font-bold text-[#1b211d]">ملخص العوائد والعمولة</h2>
          {listingType === 'donation' ? (
            <div className="rounded-xl bg-[#f4eef6] p-4 text-sm text-[#6b4e71]">
              التبرع مجاني بالكامل: العمولة <bdi dir="ltr">₪0</bdi> والنشر لمدة 30 يوماً قابلة للتجديد.
            </div>
          ) : (
            <div className="space-y-2.5 text-sm">
              {discountPreview && (
                <div
                  className={`rounded-xl p-3 text-xs ${
                    discountPreview.valid
                      ? 'bg-[#eaf3ee] text-[#295b42]'
                      : 'bg-[#fceee8] text-(--accent-terracotta)'
                  }`}
                >
                  {discountPreview.valid ? (
                    <span className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>نسبة الخصم مطابقة: {discountPreview.discountPct}% (الحد الأدنى ١٥٪)</span>
                    </span>
                  ) : (
                    <span>{discountPreview.error}</span>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between border-b border-[#e4dfd4] pb-2">
                <span className="text-[#4c5750]">سعر البيع</span>
                <span className="font-bold">
                  <Money agorot={proceedsPreview.grossAgorot} alwaysDecimals />
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[#e4dfd4] pb-2">
                <span className="text-[#4c5750]">
                  {serviceMode === 'managed' ? 'رسوم البيع المُدار (٢٠٪ شاملة الفحص)' : 'عمولة المنصة (٥٪)'}
                </span>
                <span className="font-bold text-(--accent-terracotta)">
                  <Money agorot={proceedsPreview.feeAgorot} alwaysDecimals />
                </span>
              </div>
              <div className="flex items-center justify-between text-base">
                <span className="font-bold text-[#1b211d]">صافي البائع المتوقع</span>
                <span className="font-bold text-[#295b42]">
                  <Money agorot={proceedsPreview.netProceedsBeforeInboundAgorot} alwaysDecimals />
                </span>
              </div>
              {!proceedsPreview.valid && proceedsPreview.error && (
                <p className="m-0 text-xs text-(--accent-terracotta)">{proceedsPreview.error}</p>
              )}
              <p className="m-0 text-xs text-[#4c5750]">
                قبل تكلفة إرسال البائع الاختيارية إن وُجدت. لا يتم احتساب عمولة في حال إلغاء الطلب أو إرجاعه بالكامل.
              </p>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
