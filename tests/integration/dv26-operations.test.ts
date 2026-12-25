import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { seedDatabase } from '../../src/server/db/seed';
import { createApp } from '../../src/server/http/app';

function fixture() {
  const webDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-health-'));
  const bundle = openDatabase(':memory:');
  const imageStorage = new LocalDiskImageStorage(path.join(webDistDir, 'uploads'));
  const deps = { ...bundle, webDistDir, imageStorage, otpProvider: new DevPhoneVerificationAdapter() };
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => {
    vi.restoreAllMocks();
    if (bundle.sqlite.open) bundle.sqlite.close();
    fs.rmSync(webDistDir, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(webDistDir, 'index.html'), '<html></html>');
  return { deps, app: createApp(deps), info, error };
}

it('reports availability without exposing dependency details to visitors', async () => {
  const { app, deps, info, error } = fixture();
  const health = () => app.request('/api/health');
  const ready = await health();
  expect(ready.headers.get('cache-control')).toContain('no-store');
  expect(await ready.json()).toEqual({ ok: true, service: 'jenin-marketplace' });
  expect(JSON.parse(info.mock.calls[0]![0])).toMatchObject({
    route: '/api/health', status: 200, durationMs: expect.any(Number),
  });
  await seedDatabase(deps);
  expect((await health()).status).toBe(200);
  const thumbnail = deps.sqlite.prepare<[], string>('SELECT thumb_key FROM listing_photos LIMIT 1').pluck().get()!;
  await deps.imageStorage.put(thumbnail, Buffer.alloc(0));
  expect((await health()).status).toBe(503);
  fs.rmSync(path.join(deps.webDistDir, 'uploads'), { recursive: true });
  const missing = await health();
  expect(missing.status).toBe(503);
  expect(await missing.json()).toEqual({ ok: false, service: 'jenin-marketplace' });
  expect(error.mock.calls.flat().join()).toContain('uploads');
});

it.each(['database', 'web', 'empty web'])('returns 503 for unavailable %s', async reason => {
  const { app, deps, error } = fixture();
  if (reason === 'database') deps.sqlite.close();
  else if (reason === 'empty web') fs.writeFileSync(path.join(deps.webDistDir, 'index.html'), '');
  else fs.unlinkSync(path.join(deps.webDistDir, 'index.html'));
  const response = await app.request('/api/health');
  expect(response.status).toBe(503);
  expect(error.mock.calls.flat().join()).toContain(reason === 'database' ? 'database' : 'web');
});

it('keeps identifiers and query strings out of successful and unmatched request logs', async () => {
  const { app, deps, info } = fixture();
  await seedDatabase(deps);
  expect((await app.request('/api/listings/lst_seed_dress_merchant?q=private-query')).status).toBe(200);
  expect((await app.request('/api/private-unmatched')).status).toBe(404);
  expect(JSON.parse(info.mock.calls[0]![0])).toMatchObject({ route: '/api/listings/:id', status: 200 });
  expect(JSON.parse(info.mock.calls[1]![0])).toMatchObject({ status: 404 });
  expect(JSON.stringify(info.mock.calls)).not.toMatch(/private-|lst_seed/);
});

it('distinguishes database and storage failures without logging their messages', async () => {
  const { app, deps, error } = fixture();
  app.post('/api/db', c => {
    deps.sqlite.prepare('SELECT * FROM private_missing_table').get();
    return c.text('unexpected success');
  });
  app.post('/api/disk', () => { throw Object.assign(new Error('private-file'), { code: 'ENOSPC' }); });
  for (const url of ['/api/db', '/api/disk']) {
    expect((await app.request(url, { method: 'POST' })).status).toBe(500);
  }
  expect(error.mock.calls.map(([line]) => JSON.parse(line).category)).toEqual(['database', 'storage']);
  expect(JSON.stringify(error.mock.calls)).not.toContain('private');
  // The kind of error and the place in the code are enough to find the cause.
  const [database] = error.mock.calls.map(([line]) => JSON.parse(line));
  expect(database).toMatchObject({ error: 'SqliteError', code: 'SQLITE_ERROR' });
  expect(database.at.join()).toContain('dv26-operations.test.ts');
});

it('reports failed requests by route without logging customer data or exception text', async () => {
  const { app, info, error } = fixture();
  app.post('/api/example/:id', () => { throw new Error('private-exception'); });
  const response = await app.request('/api/example/private-id?q=private-query', {
    method: 'POST', headers: { cookie: 'session=private-cookie' }, body: 'private-body',
  });
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain('private');
  expect(JSON.parse(error.mock.calls[0]![0])).toMatchObject({
    method: 'POST', route: '/api/example/:id', status: 500, durationMs: expect.any(Number), category: 'application',
  });
  expect(JSON.stringify([info.mock.calls, error.mock.calls])).not.toContain('private-');
});
