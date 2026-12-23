import type Database from 'better-sqlite3';

/**
 * Persistent SQLite sliding-window rate limiter.
 * Survives serverless container sleep/restart cycles unlike in-memory Maps.
 */
export function recordRateLimitHit(
  sqlite: Database.Database,
  bucketKey: string,
  nowMs: number,
  windowMs: number,
  limit: number,
): boolean {
  const cutoff = nowMs - windowMs;
  const run = sqlite.transaction(() => {
    sqlite.prepare('DELETE FROM rate_limit_hits WHERE bucket_key = ? AND hit_at <= ?').run(bucketKey, cutoff);
    const count = sqlite
      .prepare<[string], number>('SELECT COUNT(*) FROM rate_limit_hits WHERE bucket_key = ?')
      .pluck()
      .get(bucketKey) ?? 0;
    if (count >= limit) return false;
    sqlite.prepare('INSERT INTO rate_limit_hits (bucket_key, hit_at) VALUES (?, ?)').run(bucketKey, nowMs);
    return true;
  });
  return run.immediate();
}

export function purgeExpiredRateLimits(
  sqlite: Database.Database,
  nowMs: number,
  maxWindowMs = 60 * 60 * 1000,
): number {
  const cutoff = nowMs - maxWindowMs;
  return sqlite.prepare('DELETE FROM rate_limit_hits WHERE hit_at <= ?').run(cutoff).changes;
}
