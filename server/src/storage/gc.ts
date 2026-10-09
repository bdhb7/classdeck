import fs from 'node:fs';
import type { Ctx } from '../app.js';

const GRACE_MS = 60 * 60 * 1000;

/**
 * Deletes stored files that no lesson version or cover refers to any more (after pruned versions,
 * replaced covers, …). Files younger than an hour are kept so in-flight uploads are never touched.
 */
export function collectGarbage(ctx: Ctx) {
  const { db } = ctx;
  const orphans = db
    .prepare(
      `SELECT hash FROM blobs WHERE created_at < ? AND hash NOT IN (
         SELECT json_extract(f.value, '$.h') FROM lesson_versions v, json_each(v.manifest, '$.files') f
         UNION SELECT cover_hash FROM lessons WHERE cover_hash IS NOT NULL
         UNION SELECT avatar_hash FROM users WHERE avatar_hash IS NOT NULL)`,
    )
    .pluck()
    .all(Date.now() - GRACE_MS) as string[];
  const del = db.prepare('DELETE FROM blobs WHERE hash = ?');
  let freed = 0;
  for (const hash of orphans) {
    const file = ctx.blobs.pathFor(hash);
    try {
      freed += fs.statSync(file).size;
      fs.unlinkSync(file);
    } catch {
      /* already gone */
    }
    del.run(hash);
  }
  return { deleted: orphans.length, freed };
}
