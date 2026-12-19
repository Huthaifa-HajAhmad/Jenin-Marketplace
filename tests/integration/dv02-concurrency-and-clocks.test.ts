import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import esbuild from 'esbuild';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { startCheckout } from '../../src/server/services/checkout-service';
import { getVariantAvailability as readVariantAvailability } from '../../src/server/services/inventory-service';

describe('DV-02 Concurrency: multi-connection SQLite BEGIN IMMEDIATE locking', () => {
  const handles: Array<{ bundles: DatabaseBundle[]; tmpDir: string }> = [];

  afterEach(() => {
    while (handles.length > 0) {
      const h = handles.pop()!;
      for (const b of h.bundles) {
        b.sqlite.close();
      }
      fs.rmSync(h.tmpDir, { recursive: true, force: true });
    }
  });

  it('prevents overselling when two independent SQLite connections race for the last unit', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-conc-'));
    const dbPath = path.join(tmpDir, 'shared.db');
    const conn1 = openDatabase(dbPath);
    const conn2 = openDatabase(dbPath);
    handles.push({ bundles: [conn1, conn2], tmpDir });

    const fixedNow = () => new Date('2026-12-17T12:00:00.000Z');
    const app1 = createApp({
      db: conn1.db,
      sqlite: conn1.sqlite,
      otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
      imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
      now: fixedNow,
    });

    async function verifyOn(app: ReturnType<typeof createApp>, phone: string, aliasName: string) {
      const r1 = await app.request('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      const { devCode } = (await r1.json()) as { devCode: string };
      const r2 = await app.request('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, code: devCode, aliasName, area: 'جنين', isAdultConfirmed: true }),
      });
      const { user } = (await r2.json()) as { user: { id: string } };
      return { cookie: r2.headers.get('set-cookie')!.split(';')[0]!, userId: user.id };
    }

    const admin = await verifyOn(app1, '+970599000001', 'مشرف');
    conn1.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyOn(app1, '+970599111111', 'بائعة');
    const buyer1 = await verifyOn(app1, '+970599222222', 'مشتري 1');
    const buyer2 = await verifyOn(app1, '+970599333333', 'مشتري 2');

    const buf = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 20, g: 80, b: 50 } },
    })
      .jpeg()
      .toBuffer();
    const form = new FormData();
    form.append('file', new File([new Uint8Array(buf)], 'img.jpg', { type: 'image/jpeg' }));
    const up = await app1.request('/api/uploads/garment-photo', {
      method: 'POST',
      headers: { Cookie: seller.cookie },
      body: form,
    });
    const { photoId } = (await up.json()) as { photoId: string };

    const createRes = await app1.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        sellerChannel: 'personal',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'jackets',
        titleAr: 'جاكيت وحدة واحدة',
        descriptionAr: 'جاكيت للتجربة المتزامنة.',
        colorAr: 'رمادي',
        sizeLabel: 'M',
        sizeType: 'letter',
        condition: 'like_new',
        noKnownDefects: true,
        defects: [],
        measurements: { chestWidthCm: 52, lengthCm: 65 },
        priceAgorot: 9000,
        fulfillmentOptions: ['shop_pickup'],
        area: 'جنين',
        photoIds: [photoId],
      }),
    });
    const created = (await createRes.json()) as {
      listing: { id: string; variants: Array<{ id: string }> };
    };
    await app1.request(`/api/admin/moderation/listings/${created.listing.id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ decision: 'approve' }),
    });

    const variantId = created.listing.variants[0]!.id;

    // Two separate SQLite connections execute startCheckout simultaneously
    const [res1, res2] = await Promise.all([
      Promise.resolve().then(() =>
        startCheckout(
          { db: conn1.db, sqlite: conn1.sqlite, now: fixedNow },
          buyer1.userId,
          {
            fulfillmentMethod: 'shop_pickup',
            items: [{ listingId: created.listing.id, variantId, quantity: 1 }],
          },
        ),
      ),
      Promise.resolve().then(() =>
        startCheckout(
          { db: conn2.db, sqlite: conn2.sqlite, now: fixedNow },
          buyer2.userId,
          {
            fulfillmentMethod: 'shop_pickup',
            items: [{ listingId: created.listing.id, variantId, quantity: 1 }],
          },
        ),
      ),
    ]);

    const okCount = [res1, res2].filter((r) => r.ok).length;
    const conflictCount = [res1, res2].filter((r) => !r.ok && r.status === 409).length;
    expect(okCount).toBe(1);
    expect(conflictCount).toBe(1);

    const finalAvail = readVariantAvailability(conn1.sqlite, variantId, fixedNow().toISOString())!;
    expect(finalAvail.physicalStock).toBe(1);
    expect(finalAvail.activeReservedQty).toBe(1);
    expect(finalAvail.availableStock).toBe(0);
  });

  it('prevents overselling across two real OS worker_threads racing at an Atomics barrier', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-threads-'));
    const dbPath = path.join(tmpDir, 'shared-threads.db');
    const conn1 = openDatabase(dbPath);
    handles.push({ bundles: [conn1], tmpDir });

    const fixedNow = () => new Date('2026-12-17T12:00:00.000Z');
    const fixedNowIso = fixedNow().toISOString();
    const app = createApp({
      db: conn1.db,
      sqlite: conn1.sqlite,
      otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
      imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
      now: fixedNow,
    });

    async function verifyUser(phone: string, aliasName: string) {
      const r1 = await app.request('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      const { devCode } = (await r1.json()) as { devCode: string };
      const r2 = await app.request('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, code: devCode, aliasName, area: 'جنين', isAdultConfirmed: true }),
      });
      const { user } = (await r2.json()) as { user: { id: string } };
      return { cookie: r2.headers.get('set-cookie')!.split(';')[0]!, userId: user.id };
    }

    const admin = await verifyUser('+970599000001', 'مشرف');
    conn1.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser('+970599111111', 'بائعة');
    const buyer1 = await verifyUser('+970599222222', 'مشتري 1');
    const buyer2 = await verifyUser('+970599333333', 'مشتري 2');

    const buf = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 30, g: 70, b: 90 } },
    })
      .jpeg()
      .toBuffer();
    const form = new FormData();
    form.append('file', new File([new Uint8Array(buf)], 'img.jpg', { type: 'image/jpeg' }));
    const up = await app.request('/api/uploads/garment-photo', {
      method: 'POST',
      headers: { Cookie: seller.cookie },
      body: form,
    });
    const { photoId } = (await up.json()) as { photoId: string };

    const createRes = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        sellerChannel: 'personal',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'jackets',
        titleAr: 'معطف وحدة أخيرة',
        descriptionAr: 'تجربة سباق خيوط متعددة.',
        colorAr: 'أسود',
        sizeLabel: 'L',
        sizeType: 'letter',
        condition: 'like_new',
        noKnownDefects: true,
        defects: [],
        measurements: { chestWidthCm: 54, lengthCm: 70 },
        priceAgorot: 9500,
        fulfillmentOptions: ['shop_pickup'],
        area: 'جنين',
        photoIds: [photoId],
      }),
    });
    const created = (await createRes.json()) as {
      listing: { id: string; variants: Array<{ id: string }> };
    };
    const modRes = await app.request(`/api/admin/moderation/listings/${created.listing.id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(modRes.status).toBe(200);

    const variantId = created.listing.variants[0]!.id;

    // Bundle actual openDatabase + startCheckout into a standalone CJS file for real OS worker_threads
    const req = createRequire(path.resolve('package.json'));
    const sqlitePath = req.resolve('better-sqlite3');
    const workerEntryTs = path.join(tmpDir, 'race-worker.ts');
    const workerBundleCjs = path.join(tmpDir, 'race-worker.cjs');
    const connFile = path.resolve('src/server/db/connection.ts').replace(/\\/g, '/');
    const checkoutFile = path.resolve('src/server/services/checkout-service.ts').replace(/\\/g, '/');

    fs.writeFileSync(
      workerEntryTs,
      `
import { parentPort, workerData } from 'node:worker_threads';
import { openDatabase } from ${JSON.stringify(connFile)};
import { startCheckout } from ${JSON.stringify(checkoutFile)};

const bundle = openDatabase(workerData.dbPath);
try {
  const signal = new Int32Array(workerData.barrier);
  parentPort?.postMessage({ type: 'ready' });
  Atomics.wait(signal, 0, 0);
  const res = startCheckout(
    { db: bundle.db, sqlite: bundle.sqlite, now: () => new Date(workerData.nowIso) },
    workerData.buyerId,
    {
      fulfillmentMethod: 'shop_pickup',
      items: [{ listingId: workerData.listingId, variantId: workerData.variantId, quantity: 1 }],
    },
  );
  parentPort?.postMessage({ type: 'result', ok: res.ok, status: res.ok ? 201 : res.status });
} finally {
  bundle.sqlite.close();
}
`,
      'utf8',
    );

    await esbuild.build({
      entryPoints: [workerEntryTs],
      outfile: workerBundleCjs,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      plugins: [
        {
          name: 'resolve-native-sqlite',
          setup(build) {
            build.onResolve({ filter: /^better-sqlite3$/ }, () => ({
              path: sqlitePath,
              external: true,
            }));
          },
        },
      ],
    });

    const barrier = new SharedArrayBuffer(4);
    const signal = new Int32Array(barrier);

    function spawnRaceWorker(buyerId: string) {
      return new Promise<{ readyPromise: Promise<void>; resultPromise: Promise<{ ok: boolean; status: number }> }>(
        (resolveSetup) => {
          const worker = new Worker(workerBundleCjs, {
            workerData: {
              dbPath,
              buyerId,
              listingId: created.listing.id,
              variantId,
              nowIso: fixedNowIso,
              barrier,
            },
            execArgv: [],
          });
          let resolveReady!: () => void;
          const readyPromise = new Promise<void>((res) => {
            resolveReady = res;
          });
          const resultPromise = new Promise<{ ok: boolean; status: number }>((res, rej) => {
            let capturedResult: { ok: boolean; status: number } | null = null;
            worker.on('message', (msg: { type: string; ok?: boolean; status?: number }) => {
              if (msg.type === 'ready') resolveReady();
              if (msg.type === 'result') capturedResult = { ok: Boolean(msg.ok), status: Number(msg.status) };
            });
            worker.on('error', rej);
            worker.on('exit', (code) => {
              if (code !== 0) {
                rej(new Error(`Worker exited with code ${code}`));
                return;
              }
              if (!capturedResult) {
                rej(new Error('Worker exited without result'));
                return;
              }
              res(capturedResult);
            });
          });
          resolveSetup({ readyPromise, resultPromise });
        },
      );
    }

    const w1 = await spawnRaceWorker(buyer1.userId);
    const w2 = await spawnRaceWorker(buyer2.userId);
    await Promise.all([w1.readyPromise, w2.readyPromise]);

    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0, 2);

    const results = await Promise.all([w1.resultPromise, w2.resultPromise]);
    const okCount = results.filter((r) => r.ok && r.status === 201).length;
    const conflictCount = results.filter((r) => !r.ok && r.status === 409).length;
    expect(okCount).toBe(1);
    expect(conflictCount).toBe(1);

    const finalAvail = readVariantAvailability(conn1.sqlite, variantId, fixedNowIso)!;
    expect(finalAvail.physicalStock).toBe(1);
    expect(finalAvail.activeReservedQty).toBe(1);
    expect(finalAvail.availableStock).toBe(0);
  });
});
