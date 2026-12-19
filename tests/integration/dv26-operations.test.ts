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
  fs.rmSync(path.join(deps.webDistDir, 'uploads'), { recursive: true });
  const missing = await health();
  expect(missing.status).toBe(503);
  expect(await missing.json()).toEqual({ ok: false, service: 'jenin-marketplace' });
  expect(error.mock.calls.flat().join()).toContain('uploads');
});

it.each(['database', 'web'])('returns 503 for unavailable %s', async reason => {
  const { app, deps, error } = fixture();
  if (reason === 'database') deps.sqlite.close();
  else fs.unlinkSync(path.join(deps.webDistDir, 'index.html'));
  const response = await app.request('/api/health');
  expect(response.status).toBe(503);
  expect(error.mock.calls.flat().join()).toContain(reason);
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
    method: 'POST', route: '/api/example/:id', status: 500, durationMs: expect.any(Number),
  });
  expect(JSON.stringify([info.mock.calls, error.mock.calls])).not.toContain('private-');
});
