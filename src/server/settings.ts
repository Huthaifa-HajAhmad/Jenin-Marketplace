import path from 'node:path';
import { existsSync } from 'node:fs';
import { z } from 'zod';

const origin = z.string().trim().refine(value => {
  const url = URL.parse(value);
  return url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
    && url.pathname === '/' && !url.search && !url.hash;
}, 'Expected an HTTP or HTTPS origin without credentials or a path').transform(value => new URL(value).origin);

export const storageSettings = z.object({
  DATA_DIR: z.string().trim().min(1).default('data'),
});

const environment = storageSettings.extend({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.string().regex(/^\d+$/).default('3001').transform(Number).pipe(z.number().max(65535)),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  TRUSTED_ORIGINS: z.string().transform(value => value.split(',')).pipe(z.array(origin)).optional(),
  ALLOW_DEV_SEED: z.enum(['true', 'false']).optional(),
});

export function serverSettings(env: NodeJS.ProcessEnv) {
  const parsed = environment.safeParse(env);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map(issue => issue.path.join('.') + ' — ' + issue.message).join('\n'));
  }
  const settings = parsed.data;
  if (settings.NODE_ENV === 'production') checkProduction(settings);
  return {
    hostname: settings.HOST, port: settings.PORT, dataDir: path.resolve(settings.DATA_DIR),
    trustProxy: settings.TRUST_PROXY === 'true', trustedOrigins: settings.TRUSTED_ORIGINS,
  };
}

function checkProduction(settings: z.infer<typeof environment>) {
  const blockers = [
    'Development phone verification cannot run in production.',
    'Simulated cash collection cannot process real payments.',
  ];
  if (!path.isAbsolute(settings.DATA_DIR)) blockers.push('Set an absolute DATA_DIR.');
  if (!settings.TRUSTED_ORIGINS?.every(value => value.startsWith('https://'))) {
    blockers.push('Set TRUSTED_ORIGINS to HTTPS origins.');
  }
  if (settings.PORT === 0) blockers.push('Set PORT to a fixed port.');
  if (settings.ALLOW_DEV_SEED === 'true') blockers.push('Disable ALLOW_DEV_SEED.');
  for (const file of ['dist/server/index.mjs', 'dist/web/index.html', 'dist/web/sw.js']) {
    if (!existsSync(file)) blockers.push('Missing build file ' + file);
  }
  throw new Error('Production launch blocked\n' + blockers.join('\n'));
}
