import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { expect } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import type { PushDeliveryProvider } from '../../src/server/adapters/web-push';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { createApp } from '../../src/server/http/app';

export interface IsolatedHandle {
  bundle: DatabaseBundle;
  tmpDir: string;
}

export function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie');
  if (!raw) throw new Error('Missing cookie');
  return raw.split(';')[0]!;
}

async function sampleJpeg(): Promise<Buffer> {
  return sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 36, g: 85, b: 60 } },
  })
    .jpeg()
    .toBuffer();
}

export function createIsolatedNotificationApp(
  handles: IsolatedHandle[],
  initialIso = '2026-12-10T10:00:00.000Z',
  staffReceipts = false,
  pushProvider?: PushDeliveryProvider,
) {
  let clockMs = new Date(initialIso).getTime();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv05b-'));
  const bundle = openDatabase(path.join(tmpDir, 'isolated.db'));

  const deps = {
    db: bundle.db,
    sqlite: bundle.sqlite,
    otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
    imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
    pushProvider,
    now: () => new Date(clockMs),
    config: {
      staffReceipts,
      inspectionDecisionHours: 24,
      acceptedOfferCheckoutHours: 12,
      returnWindowHours: 24,
      defaultParcelDeliveryFeeAgorot: 2000,
    },
  };
  const app = createApp(deps);

  handles.push({ bundle, tmpDir });
  return {
    app,
    bundle,
    setIso: (iso: string) => {
      clockMs = new Date(iso).getTime();
    },
    advanceHours: (h: number) => {
      clockMs += h * 60 * 60 * 1000;
    },
  };
}

export async function verifyTestUser(
  app: ReturnType<typeof createApp>,
  phone: string,
  aliasName: string,
) {
  const reqRes = await app.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  const { devCode } = (await reqRes.json()) as { devCode: string };
  const verRes = await app.request('/api/auth/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, code: devCode, aliasName, area: 'جنين', isAdultConfirmed: true }),
  });
  const { user } = (await verRes.json()) as { user: { id: string } };
  return { cookie: extractCookie(verRes), userId: user.id };
}

export async function createApprovedTestListing(
  app: ReturnType<typeof createApp>,
  adminCookie: string,
  sellerCookie: string,
  opts: { titleAr: string; priceAgorot?: number; listingType?: 'sale' | 'donation'; category?: string; managed?: boolean; fulfillmentOptions?: string[] },
) {
  const form = new FormData();
  form.append('file', new File([new Uint8Array(await sampleJpeg())], 'item.jpg', { type: 'image/jpeg' }));
  const upRes = await app.request('/api/uploads/garment-photo', {
    method: 'POST',
    headers: { Cookie: sellerCookie },
    body: form,
  });
  const { photoId } = (await upRes.json()) as { photoId: string };
  const isDonation = opts.listingType === 'donation';
  const createRes = await app.request('/api/seller/listings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: sellerCookie },
    body: JSON.stringify({
      photoIds: [photoId],
      sellerChannel: 'personal',
      listingType: isDonation ? 'donation' : 'sale',
      serviceMode: opts.managed ? 'managed' : 'self',
      isNegotiable: opts.managed,
      estimatedValueAgorot: opts.managed ? 12000 : undefined,
      category: opts.category ?? 'trousers',
      titleAr: opts.titleAr,
      descriptionAr: 'قطعة نظيفة جدا بحالة ممتازة ومقاس واضح',
      colorAr: 'أزرق',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'like_new',
      noKnownDefects: true,
      measurements: { waistCm: 40, inseamCm: 78, lengthCm: 102 },
      priceAgorot: isDonation ? 0 : (opts.priceAgorot ?? 12000),
      fulfillmentOptions: opts.fulfillmentOptions ?? ['shop_pickup'],
      area: 'جنين',
    }),
  });
  expect(createRes.status).toBe(201);
  const { listing } = (await createRes.json()) as {
    listing: { id: string; variants: Array<{ id: string }> };
  };
  const route = opts.managed
    ? `/api/admin/managed/${listing.id}/intake`
    : `/api/admin/moderation/listings/${listing.id}/decision`;
  const appRes = await app.request(route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify(opts.managed ? { estimatedValueAgorot: 14000, priceAgorot: 14000 } : { decision: 'approve', note: 'موافق' }),
  });
  expect(appRes.status).toBe(200);
  return { listingId: listing.id, variantId: listing.variants[0]!.id };
}
