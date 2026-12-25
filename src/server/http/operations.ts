import { readFile } from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { Hono } from 'hono';
import { routePath } from 'hono/route';
import { describeError, logFailure } from '../error-log';
import type { AppDependencies } from './context';

async function unavailableDependency(deps: AppDependencies) {
  let checking = 'database';
  try {
    const photo = deps.sqlite.prepare<[], string>('SELECT thumb_key FROM listing_photos LIMIT 1').pluck().get();
    checking = 'uploads';
    if (photo && !(await deps.imageStorage.get(photo))?.data.length) return checking;
    checking = 'web';
    if (deps.webDistDir && !(await readFile(path.join(deps.webDistDir, 'index.html'))).length) return checking;
    return null;
  } catch (error) {
    logFailure('health_check_error', { dependency: checking, ...describeError(error) });
    return checking;
  }
}

function errorCategory(error: Error) {
  if (error instanceof Database.SqliteError) return 'database';
  if ('code' in error && ['ENOSPC', 'EROFS', 'EIO', 'ENOENT', 'EACCES'].includes(String(error.code))) {
    return 'storage';
  }
  return 'application';
}

export function registerOperations(app: Hono, deps: AppDependencies) {
  app.onError((_error, c) =>
    c.json({ error: 'حدث خطأ غير متوقع في الخادم. يرجى المحاولة لاحقاً.' }, 500),
  );
  app.use('*', async (c, next) => {
    const start = performance.now();
    await next();
    const status = c.res.status;
    const record = JSON.stringify({
      time: new Date().toISOString(), event: 'request', method: c.req.method,
      route: routePath(c), status, durationMs: Math.round(performance.now() - start),
      category: c.error && errorCategory(c.error),
      ...(c.error && describeError(c.error)),
    });
    if (status >= 500) console.error(record);
    else console.info(record);
  });

  app.get('/api/health', async c => {
    const dependency = await unavailableDependency(deps);
    if (dependency) {
      console.error(JSON.stringify({ time: new Date().toISOString(), event: 'health_failed', dependency }));
    }
    return c.json({ ok: !dependency, service: 'jenin-marketplace' }, dependency ? 503 : 200);
  });
}
