import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, it, onTestFinished } from 'vitest';
import { serverSettings } from '../../src/server/settings';

it('keeps local defaults and supports isolated test servers', () => {
  expect(serverSettings({})).toMatchObject({ hostname: '127.0.0.1', port: 3001, trustProxy: false });
  expect(serverSettings({ NODE_ENV: 'test', PORT: '0', TRUST_PROXY: 'true',
    TRUSTED_ORIGINS: 'https://example.org/, http://localhost:5173' })).toMatchObject({
    port: 0, trustProxy: true, trustedOrigins: ['https://example.org', 'http://localhost:5173'],
  });
});

it.each([
  ['PORT', '65536'], ['PORT', '1.2'], ['PORT', ''], ['HOST', '  '], ['DATA_DIR', ''],
  ['NODE_ENV', 'prod'], ['TRUST_PROXY', 'yes'], ['TRUSTED_ORIGINS', 'https://example.org/path'],
  ['TRUSTED_ORIGINS', 'https://name@example.org'], ['TRUSTED_ORIGINS', 'file:///'],
])('rejects invalid %s before listening', (key, value) => {
  expect(() => serverSettings({ [key]: value })).toThrow(key);
});

it.each(['production', 'check', 'missing build'])('blocks %s before creating storage', (mode) => {
  const root = mkdtempSync(path.join(tmpdir(), 'jenin-settings-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'unused');
  const missing = mode === 'missing build';
  const files = ['dist/server/index.mjs', 'dist/web/index.html', 'dist/web/sw.js'];
  if (!missing) {
    for (const file of files) {
      mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
      writeFileSync(path.join(root, file), '');
    }
  }
  const loader = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
  const result = spawnSync(process.execPath, ['--import', loader, path.resolve('src/server/index.ts'),
    ...(mode === 'check' ? ['--check-production'] : [])], {
    cwd: root, encoding: 'utf8', timeout: 20000,
    env: { ...process.env, NODE_ENV: mode === 'check' ? 'development' : 'production',
      DATA_DIR: data, PORT: '3001', TRUSTED_ORIGINS: 'https://example.org', ALLOW_DEV_SEED: undefined },
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/phone verification/i);
  expect(result.stderr).toMatch(/simulated cash/i);
  if (missing) {
    for (const file of files) expect(result.stderr).toContain('Missing build file ' + file);
  } else {
    expect(result.stderr).not.toMatch(/Missing build file|Set an absolute|Set TRUSTED|fixed port|Disable ALLOW/);
  }
  expect(existsSync(data)).toBe(false);
}, 25000);

it.each([undefined, 'relative'])('reports unsuitable production settings with DATA_DIR=%s', DATA_DIR => {
  expect(() => serverSettings({ NODE_ENV: 'production', DATA_DIR, PORT: '0',
    TRUSTED_ORIGINS: 'http://example.org', ALLOW_DEV_SEED: 'true' }))
    .toThrow(/absolute DATA_DIR.*HTTPS.*fixed port.*ALLOW_DEV_SEED/s);
});
