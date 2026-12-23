import fs from 'node:fs/promises';
import path from 'node:path';
import type Database from 'better-sqlite3';
import type { ImageStorageProvider } from '../adapters/image-storage';

interface OrphanPhotoRow {
  id: string;
  display_key: string;
  thumb_key: string;
}

/**
 * Deletes uploaded photos never attached to a listing (`listing_id IS NULL`)
 * after `maxAgeHours`, and (when `uploadsDir` is supplied) sweeps unreferenced
 * files left on disk after cascaded DB deletions older than `maxAgeHours`.
 * Photos linked to active or archived listings (order/dispute evidence) are kept.
 */
export async function purgeOrphanPhotos(
  sqlite: Database.Database,
  imageStorage: ImageStorageProvider,
  now = new Date(),
  maxAgeHours = 24,
  uploadsDir?: string,
): Promise<{ purgedCount: number }> {
  const cutoffMs = now.getTime() - maxAgeHours * 60 * 60 * 1000;
  const cutoffIso = new Date(cutoffMs).toISOString();
  const rows = sqlite
    .prepare<[string], OrphanPhotoRow>(
      `SELECT id, display_key, thumb_key
       FROM listing_photos
       WHERE listing_id IS NULL AND created_at <= ?
       ORDER BY created_at ASC
       LIMIT 200`,
    )
    .all(cutoffIso);

  let purgedCount = 0;
  for (const row of rows) {
    await Promise.all([
      imageStorage.delete(row.display_key).catch(() => undefined),
      imageStorage.delete(row.thumb_key).catch(() => undefined),
    ]);
    const deleted = sqlite
      .prepare('DELETE FROM listing_photos WHERE id = ? AND listing_id IS NULL')
      .run(row.id);
    purgedCount += deleted.changes;
  }

  if (uploadsDir) {
    const entries = await fs.readdir(uploadsDir, { withFileTypes: true }).catch(() => []);
    if (entries.length > 0) {
      const referenced = new Set<string>(
        sqlite
          .prepare<[], string>(
            'SELECT display_key FROM listing_photos UNION SELECT thumb_key FROM listing_photos',
          )
          .pluck()
          .all(),
      );
      for (const entry of entries) {
        if (!entry.isFile() || referenced.has(entry.name)) continue;
        const stat = await fs.stat(path.join(uploadsDir, entry.name)).catch(() => null);
        if (!stat || stat.mtimeMs > cutoffMs) continue;
        await imageStorage.delete(entry.name).catch(() => undefined);
        purgedCount += 1;
      }
    }
  }

  return { purgedCount };
}
