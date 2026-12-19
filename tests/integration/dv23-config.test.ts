import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

it.each(['production', 'check'])('blocks %s before creating storage', (mode) => {
  const root = mkdtempSync(path.join(tmpdir(), 'jenin-settings-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'unused');
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/server/index.ts',
    ...(mode === 'check' ? ['--check-production'] : [])], {
    encoding: 'utf8', timeout: 10000,
    env: { ...process.env, NODE_ENV: mode === 'check' ? 'development' : 'production',
      DATA_DIR: data, TRUSTED_ORIGINS: 'http://example.org', ALLOW_DEV_SEED: 'true' },
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/phone verification/i);
  expect(result.stderr).toMatch(/simulated cash/i);
  expect(result.stderr).toContain('ALLOW_DEV_SEED');
  expect(result.stderr).toContain('HTTPS');
  expect(existsSync(data)).toBe(false);
}, 15000);
