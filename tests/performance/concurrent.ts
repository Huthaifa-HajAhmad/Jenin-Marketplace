import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { seedDatabase } from '../../src/server/db/seed';
import { populate, summarize } from './marketplace';

async function start(root: string, servers: ChildProcess[]) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts'], {
    env: { ...process.env, DATA_DIR: root, HOST: '127.0.0.1', PORT: '0', NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true,
  });
  servers.push(child);
  const lines = createInterface({ input: child.stdout });
  const [line] = await once(lines, 'line', { signal: AbortSignal.timeout(20000) });
  const origin = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert(origin, 'Local server did not report its address');
  return origin;
}

function post(url: string, body: object, cookie = '') {
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify(body) });
}

async function account(origin: string, phone: string) {
  const challenge = await post(origin + '/api/auth/request-otp', { phone });
  assert.equal(challenge.status, 200);
  const code = (await challenge.json()).devCode;
  const response = await post(origin + '/api/auth/verify-otp', { phone, code, isAdultConfirmed: true });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  assert(cookie);
  return { cookie, id: (await response.json()).user.id };
}

async function exercise({ sqlite }: DatabaseBundle, a: string, b: string, count: number, rounds: number) {
  const first = await account(a, '+970599777441');
  const second = await account(b, '+970599777442');
  const seller = await account(a, '+970599800001');
  const times: number[] = [];
  const holds = sqlite.prepare(`SELECT holder_user_id, checkout_session_id, qty FROM inventory_reservations
    WHERE variant_id = ? AND status = 'active' AND kind = 'checkout_hold'`);
  for (let n = 0; n < rounds; n++) {
    const index = 2 * n + 1;
    const item = { listingId: 'item-' + index, variantId: 'variant-' + index, quantity: 1 };
    const order = { fulfillmentMethod: 'shop_pickup', items: [item] };
    const startTime = performance.now();
    const [left, right, shop, search] = await Promise.all([
      post(a + '/api/checkout/start', order, first.cookie),
      post(b + '/api/checkout/start', order, second.cookie),
      fetch(a + '/api/seller/listings', { headers: { cookie: seller.cookie } }),
      fetch(b + '/api/listings?q=صيفي', { headers: { cookie: second.cookie } }),
    ]);
    const [leftBody, rightBody, inventory, results] = await Promise.all([left, right, shop, search].map(r => r.json()));
    times.push(performance.now() - startTime);
    assert.deepEqual([left.status, right.status].sort(), [201, 409]);
    assert.equal(shop.status, 200);
    assert.equal(search.status, 200);
    assert.equal(results.total, Math.ceil(count / 2));
    assert.equal(inventory.items.length, Math.ceil((count - 1) / 25));
    assert(inventory.items.some((row: { id: string }) => row.id === 'item-1'));
    const winner = left.status === 201 ? first : second;
    const session = (left.status === 201 ? leftBody : rightBody).checkoutSessionId;
    assert(session);
    assert.deepEqual(holds.all(item.variantId), [{ holder_user_id: winner.id, checkout_session_id: session, qty: 1 }]);
  }
  // Shop 1 owns the first contested item. Check both views after all writes have finished.
  const shop = await fetch(a + '/api/seller/listings', { headers: { cookie: seller.cookie } });
  assert.equal(shop.status, 200);
  const held = (await shop.json()).items.find((row: { id: string }) => row.id === 'item-1');
  assert.equal(held.variants[0].activeReservedQty, 1);
  assert.equal(held.variants[0].availableStock, 0);
  const winter = await fetch(b + '/api/listings?q=شتوي', { headers: { cookie: second.cookie } });
  assert.equal(winter.status, 200);
  assert.equal((await winter.json()).total, Math.floor(count / 2) - rounds);
  return { rounds, reservations: rounds, conflicts: rounds, searches: rounds, sellerReads: rounds, ...summarize(times) };
}

export async function concurrentBenchmark(count: number, rounds: number) {
  assert(count >= 2 * rounds && rounds > 0);
  const root = mkdtempSync(path.join(os.tmpdir(), 'jenin-concurrent-'));
  const servers: ChildProcess[] = [];
  let bundle: DatabaseBundle | undefined;
  try {
    bundle = openDatabase(path.join(root, 'jenin.db'));
    const imageStorage = new LocalDiskImageStorage(path.join(root, 'uploads'));
    await seedDatabase({ ...bundle, imageStorage });
    populate(bundle, count);
    const [a, b] = await Promise.all([start(root, servers), start(root, servers)]);
    return await exercise(bundle, a, b, count, rounds);
  } finally {
    await Promise.all(servers.map(async child => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const stopped = once(child, 'exit');
      child.kill();
      await stopped;
    }));
    bundle?.sqlite.close();
    rmSync(root, { recursive: true, force: true });
  }
}
