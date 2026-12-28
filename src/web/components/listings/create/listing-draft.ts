import type {
  AllowedCategory,
  ConditionGrade,
  DefectCode,
  EditorMode,
  FulfillmentOption,
  MeasurementKey,
  SizeType,
} from '@domain/listings/rules';
import type { ListingType, SellerChannel, ServiceMode } from '@domain/pricing/fees';
import { normalizeDigits, parsePositiveArabicDecimal, parseShekelsToAgorot } from '@shared/arabic/normalize';

export interface ExtraVariantDraft {
  sizeLabel: string;
  colorAr: string;
  stock: string;
}

/** Everything the seller types on the create form, kept as raw text until submit. */
export interface ListingDraft {
  sellerChannel: SellerChannel;
  editorMode: EditorMode;
  listingType: ListingType;
  serviceMode: ServiceMode;
  category: AllowedCategory;
  titleAr: string;
  descriptionAr: string;
  brand: string;
  colorAr: string;
  sizeLabel: string;
  sizeType: SizeType;
  /** Empty until the seller chooses, so nobody publishes a condition they did not pick. */
  condition: ConditionGrade | '';
  isSealed: boolean;
  /** Null until the seller answers. */
  noKnownDefects: boolean | null;
  defects: DefectCode[];
  defectDetails: string;
  measurements: Partial<Record<MeasurementKey, string>>;
  priceInput: string;
  regularPriceInput: string;
  estimatedValueInput: string;
  privateMinInput: string;
  isNegotiable: boolean;
  fulfillmentOptions: FulfillmentOption[];
  area: string;
  primaryStock: string;
  extraVariants: ExtraVariantDraft[];
}

export const INITIAL_DRAFT: ListingDraft = {
  sellerChannel: 'personal',
  editorMode: 'simple',
  listingType: 'sale',
  serviceMode: 'self',
  category: 'jackets',
  titleAr: '',
  descriptionAr: '',
  brand: '',
  colorAr: '',
  sizeLabel: '',
  sizeType: 'letter',
  condition: '',
  isSealed: false,
  noKnownDefects: null,
  defects: [],
  defectDetails: '',
  measurements: {},
  priceInput: '',
  regularPriceInput: '',
  estimatedValueInput: '',
  privateMinInput: '',
  isNegotiable: false,
  fulfillmentOptions: ['shop_pickup'],
  area: '',
  primaryStock: '1',
  extraVariants: [],
};

export type DraftPatch = (patch: Partial<ListingDraft>) => void;

/** An extra size row with only one of its size and colour filled in. */
export function isIncompleteVariant(row: ExtraVariantDraft): boolean {
  return Boolean(row.sizeLabel.trim()) !== Boolean(row.colorAr.trim());
}

/** A whole stock count of at least 1, accepting Arabic-Indic digits. */
function parseStock(raw: string): number {
  return Math.max(1, Math.trunc(Number(normalizeDigits(raw)) || 1));
}

export function parseMeasurements(raw: ListingDraft['measurements']): Partial<Record<MeasurementKey, number>> {
  const parsed: Partial<Record<MeasurementKey, number>> = {};
  for (const [key, value] of Object.entries(raw)) {
    const n = value ? parsePositiveArabicDecimal(value) : null;
    if (n !== null) parsed[key as MeasurementKey] = n;
  }
  return parsed;
}

/** The agorot amounts the form shows and sends (1 shekel = 100 agorot). */
export function draftAmounts(draft: ListingDraft) {
  return {
    priceAgorot: draft.listingType === 'donation' ? 0 : (parseShekelsToAgorot(draft.priceInput) ?? 0),
    regularAgorot: parseShekelsToAgorot(draft.regularPriceInput),
    estimatedAgorot: parseShekelsToAgorot(draft.estimatedValueInput),
    privateMinAgorot: parseShekelsToAgorot(draft.privateMinInput),
  };
}

/**
 * The price fields. A regular price only counts for shop sales, an estimated value
 * only for "we sell it for you", and a private minimum only for advanced negotiable listings.
 */
function listingPrices(draft: ListingDraft, isSale: boolean, serviceMode: ServiceMode) {
  const { priceAgorot, regularAgorot, estimatedAgorot, privateMinAgorot } = draftAmounts(draft);
  return {
    priceAgorot,
    regularPriceAgorot: draft.sellerChannel === 'merchant' && isSale ? regularAgorot : null,
    estimatedValueAgorot: serviceMode === 'managed' ? (estimatedAgorot ?? priceAgorot) : null,
    privateMinPriceAgorot: draft.editorMode === 'advanced' && draft.isNegotiable ? privateMinAgorot : null,
    isNegotiable: isSale ? draft.isNegotiable : false,
  };
}

/** Advanced listings send the first size plus every extra row that has both a size and a colour. */
function listingVariants(draft: ListingDraft) {
  if (draft.editorMode !== 'advanced') return undefined;
  return [
    { sizeLabel: draft.sizeLabel, colorAr: draft.colorAr, physicalStock: parseStock(draft.primaryStock) },
    ...draft.extraVariants
      .filter((v) => v.sizeLabel.trim() && v.colorAr.trim())
      .map((v) => ({ sizeLabel: v.sizeLabel.trim(), colorAr: v.colorAr.trim(), physicalStock: parseStock(v.stock) })),
  ];
}

/** Turns the draft into the body of POST /api/seller/listings. */
export function buildListingPayload(draft: ListingDraft, photoIds: string[]) {
  const isSale = draft.listingType === 'sale';
  const serviceMode = isSale ? draft.serviceMode : 'self';
  return {
    sellerChannel: draft.sellerChannel,
    editorMode: draft.editorMode,
    listingType: draft.listingType,
    serviceMode,
    category: draft.category,
    titleAr: draft.titleAr,
    descriptionAr: draft.descriptionAr,
    brand: draft.brand.trim() || undefined,
    colorAr: draft.colorAr,
    sizeLabel: draft.sizeLabel,
    sizeType: draft.sizeType,
    condition: draft.condition,
    isSealed: draft.category === 'socks_sealed' ? draft.isSealed : undefined,
    noKnownDefects: draft.noKnownDefects,
    defects: draft.noKnownDefects ? [] : draft.defects,
    defectDetails: draft.defectDetails.trim() || undefined,
    measurements: parseMeasurements(draft.measurements),
    ...listingPrices(draft, isSale, serviceMode),
    fulfillmentOptions: draft.fulfillmentOptions,
    area: draft.area.trim(),
    photoIds,
    variants: listingVariants(draft),
  };
}
