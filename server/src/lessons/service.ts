import { ulid } from 'ulid';
import type { Ctx } from '../app.js';
import type { SessionUser } from '../auth/sessions.js';
import { HttpError, notFound } from '../lib/errors.js';
import { mimeFor, type Manifest } from '../storage/blobs.js';
import { schoolLibraryEnabled } from '../lib/settings.js';

export type Access = 'view' | 'edit' | 'owner';
export type DisplayMode = 'responsive' | 'fit' | 'fill';

export interface LessonRow {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  display_mode: DisplayMode;
  current_version_id: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  cover_hash: string | null;
  cover_type: string | null;
  cover_custom: number;
  cover_version_id: string | null;
  folder_id: string | null;
  school_shared_at: number | null;
}

/**
 * The single gate for every lesson read/write. Returns 404 (not 403) for lessons the
 * user can't see, so ids can't be probed. Sharing (M5) plugs in here.
 */
export function requireLessonAccess(ctx: Ctx, user: SessionUser, lessonId: string, need: Access, opts: { trashed?: boolean } = {}): LessonRow {
  const lesson = ctx.db
    .prepare(`SELECT * FROM lessons WHERE id = ? AND deleted_at IS ${opts.trashed ? 'NOT NULL' : 'NULL'}`)
    .get(lessonId) as LessonRow | undefined;
  if (!lesson || !canAccessLesson(ctx, user, lesson, need)) throw notFound('Lesson not found.');
  return lesson;
}

export type Permission = 'owner' | 'edit' | 'view';
const RANK: Record<Permission, number> = { view: 1, edit: 2, owner: 3 };

/**
 * What this user may do with this lesson: owner > shared with them (edit/view) > published to the school
 * library (view). null = no access. This is the only place the rule lives.
 */
export function lessonPermission(ctx: Ctx, user: SessionUser, lesson: Pick<LessonRow, 'id' | 'owner_id' | 'school_shared_at'>): Permission | null {
  if (lesson.owner_id === user.id) return 'owner';
  const share = ctx.db.prepare('SELECT permission FROM lesson_shares WHERE lesson_id = ? AND user_id = ?').pluck().get(lesson.id, user.id) as
    | Permission
    | undefined;
  if (share) return share;
  if (lesson.school_shared_at && schoolLibraryEnabled(ctx)) return 'view';
  return null;
}

export function canAccessLesson(ctx: Ctx, user: SessionUser, lesson: Pick<LessonRow, 'id' | 'owner_id' | 'school_shared_at'>, need: Access): boolean {
  const p = lessonPermission(ctx, user, lesson);
  return p !== null && RANK[p] >= RANK[need];
}

const manifestSize = (m: Manifest) => Object.values(m.files).reduce((n, f) => n + f.s, 0);

export function singleFileManifest(ctx: Ctx, html: string): { manifest: Manifest; size: number } {
  return filesManifest(ctx, new Map([['index.html', Buffer.from(html, 'utf8')]]), 'index.html');
}

export function filesManifest(ctx: Ctx, files: Map<string, Buffer>, entry: string): { manifest: Manifest; size: number } {
  const manifest: Manifest = { entry, files: {} };
  for (const [path, data] of files) {
    const t = mimeFor(path);
    if (!t) continue; // unreachable for zips (filtered earlier); defensive
    manifest.files[path] = { h: ctx.blobs.put(data), s: data.length, t };
  }
  return { manifest, size: manifestSize(manifest) };
}

/** Same lesson, new entry HTML; every other file (images, audio…) is kept. */
export function withEntryHtml(ctx: Ctx, manifest: Manifest, html: string): { manifest: Manifest; size: number } {
  const buf = Buffer.from(html, 'utf8');
  const next: Manifest = {
    entry: manifest.entry,
    files: { ...manifest.files, [manifest.entry]: { h: ctx.blobs.put(buf), s: buf.length, t: 'text/html; charset=utf-8' } },
  };
  return { manifest: next, size: manifestSize(next) };
}

/** Bytes of distinct files referenced by any of the user's lessons (all versions, trash included) plus covers. */
export function storageUsed(ctx: Ctx, userId: string): number {
  return (
    (ctx.db
      .prepare(
        `SELECT COALESCE(SUM(b.size), 0) FROM blobs b WHERE b.hash IN (
           SELECT json_extract(f.value, '$.h') FROM lessons l
             JOIN lesson_versions v ON v.lesson_id = l.id, json_each(v.manifest, '$.files') f
           WHERE l.owner_id = ?
           UNION SELECT cover_hash FROM lessons WHERE owner_id = ? AND cover_hash IS NOT NULL)`,
      )
      .pluck()
      .get(userId, userId) as number) ?? 0
  );
}

export function quotaOf(ctx: Ctx, userId: string): number {
  return ctx.db.prepare('SELECT quota_bytes FROM users WHERE id = ?').pluck().get(userId) as number;
}

/** Conservative check before storing new bytes (doesn't credit deduplication). */
export function assertQuota(ctx: Ctx, userId: string, addingBytes: number) {
  const quota = quotaOf(ctx, userId);
  if (storageUsed(ctx, userId) + addingBytes > quota) {
    const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;
    throw new HttpError(
      413,
      `Your storage is full (limit ${mb(quota)}). Delete old lessons or empty the trash, or ask your administrator for more space.`,
      'quota_exceeded',
    );
  }
}

export function createLesson(
  ctx: Ctx,
  ownerId: string,
  data: { title: string; description?: string; displayMode?: DisplayMode },
  manifest: Manifest,
  size: number,
) {
  const id = ulid();
  const now = Date.now();
  ctx.db.transaction(() => {
    ctx.db
      .prepare(
        'INSERT INTO lessons (id, owner_id, title, description, display_mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, ownerId, data.title, data.description ?? '', data.displayMode ?? 'responsive', now, now);
    addVersion(ctx, id, ownerId, manifest, size);
    reindexLesson(ctx, id);
  })();
  return id;
}

export interface Labels {
  levels: string[];
  skills: string[];
  tags: string[];
}

export function getLabels(ctx: Ctx, lessonIds: string[]): Map<string, Labels> {
  const out = new Map<string, Labels>(lessonIds.map((id) => [id, { levels: [], skills: [], tags: [] }]));
  if (!lessonIds.length) return out;
  const marks = lessonIds.map(() => '?').join(',');
  for (const [table, col, key] of [
    ['lesson_levels', 'level', 'levels'],
    ['lesson_skills', 'skill', 'skills'],
    ['lesson_tags', 'tag', 'tags'],
  ] as const) {
    const rows = ctx.db.prepare(`SELECT lesson_id, ${col} AS v FROM ${table} WHERE lesson_id IN (${marks}) ORDER BY ${col}`).all(...lessonIds) as {
      lesson_id: string;
      v: string;
    }[];
    for (const r of rows) out.get(r.lesson_id)![key].push(r.v);
  }
  return out;
}

export function setLabels(ctx: Ctx, lessonId: string, labels: Partial<Labels>) {
  const { db } = ctx;
  db.transaction(() => {
    for (const [table, col, values] of [
      ['lesson_levels', 'level', labels.levels],
      ['lesson_skills', 'skill', labels.skills],
      ['lesson_tags', 'tag', labels.tags],
    ] as const) {
      if (!values) continue;
      db.prepare(`DELETE FROM ${table} WHERE lesson_id = ?`).run(lessonId);
      const ins = db.prepare(`INSERT OR IGNORE INTO ${table} (lesson_id, ${col}) VALUES (?, ?)`);
      for (const v of values) ins.run(lessonId, v);
    }
    reindexLesson(ctx, lessonId);
  })();
}

/** Keeps the full-text index in step with title/description/tags. */
export function reindexLesson(ctx: Ctx, lessonId: string) {
  const { db } = ctx;
  const l = db.prepare('SELECT title, description FROM lessons WHERE id = ?').get(lessonId) as { title: string; description: string } | undefined;
  db.prepare('DELETE FROM lessons_fts WHERE lesson_id = ?').run(lessonId);
  if (!l) return;
  const tags = (db.prepare('SELECT tag FROM lesson_tags WHERE lesson_id = ?').pluck().all(lessonId) as string[]).join(' ');
  db.prepare('INSERT INTO lessons_fts (lesson_id, title, description, tags) VALUES (?, ?, ?, ?)').run(lessonId, l.title, l.description, tags);
}

/** Copies the current version, labels and cover into a new lesson owned by `ownerId`. Files are shared (dedup), so it's free. */
export function duplicateLesson(ctx: Ctx, source: LessonRow, ownerId: string, title: string, folderId: string | null) {
  const { db } = ctx;
  const row = db.prepare('SELECT manifest, size FROM lesson_versions WHERE id = ?').get(source.current_version_id) as { manifest: string; size: number };
  let id = '';
  db.transaction(() => {
    id = createLesson(ctx, ownerId, { title, description: source.description, displayMode: source.display_mode }, JSON.parse(row.manifest), row.size);
    const vid = db.prepare('SELECT current_version_id FROM lessons WHERE id = ?').pluck().get(id) as string;
    const coverUpToDate = source.cover_custom || source.cover_version_id === source.current_version_id;
    db.prepare('UPDATE lessons SET folder_id = ?, cover_hash = ?, cover_type = ?, cover_custom = ?, cover_version_id = ? WHERE id = ?').run(
      folderId,
      source.cover_hash,
      source.cover_type,
      source.cover_custom,
      coverUpToDate ? vid : null,
      id,
    );
    setLabels(ctx, id, getLabels(ctx, [source.id]).get(source.id)!);
  })();
  return id;
}

/** Permanently removes a lesson; its files are freed by the garbage collector. */
export function purgeLesson(ctx: Ctx, lessonId: string) {
  ctx.db.transaction(() => {
    ctx.db.prepare('DELETE FROM lessons_fts WHERE lesson_id = ?').run(lessonId);
    ctx.db.prepare('DELETE FROM lessons WHERE id = ?').run(lessonId);
  })();
}

/** Appends a version, points the lesson at it and prunes old versions beyond VERSION_KEEP. */
export function addVersion(ctx: Ctx, lessonId: string, userId: string, manifest: Manifest, size: number) {
  const { db } = ctx;
  const vid = ulid();
  const now = Date.now();
  db.transaction(() => {
    const n = ((db.prepare('SELECT MAX(n) FROM lesson_versions WHERE lesson_id = ?').pluck().get(lessonId) as number | null) ?? 0) + 1;
    db.prepare('INSERT INTO lesson_versions (id, lesson_id, n, manifest, size, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      vid,
      lessonId,
      n,
      JSON.stringify(manifest),
      size,
      userId,
      now,
    );
    db.prepare('UPDATE lessons SET current_version_id = ?, updated_at = ? WHERE id = ?').run(vid, now, lessonId);
    db.prepare('DELETE FROM lesson_versions WHERE lesson_id = ? AND n <= ?').run(lessonId, n - ctx.cfg.versionKeep);
  })();
  return vid;
}

export function currentManifest(ctx: Ctx, lesson: LessonRow): Manifest {
  const row = ctx.db.prepare('SELECT manifest FROM lesson_versions WHERE id = ?').pluck().get(lesson.current_version_id) as string | undefined;
  if (!row) throw notFound('Lesson content not found.');
  return JSON.parse(row) as Manifest;
}

export function readEntryHtml(ctx: Ctx, manifest: Manifest): string {
  return ctx.blobs.read(manifest.files[manifest.entry].h).toString('utf8');
}

export function isMultiFile(manifest: Manifest) {
  return Object.keys(manifest.files).length > 1;
}

/** Pulls a sensible default title from <title> or the first <h1>. */
export function guessTitle(html: string): string | undefined {
  const m = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(html) ?? /<h1[^>]*>([\s\S]{1,300}?)<\/h1>/i.exec(html);
  const t = m?.[1]
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return t || undefined;
}

/** Identifies png/jpeg/webp by magic bytes; anything else is refused (no SVG: it could carry script). */
export function imageType(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function setCover(ctx: Ctx, lessonId: string, data: Buffer, type: string, custom: boolean, versionId: string | null) {
  const hash = ctx.blobs.put(data);
  ctx.db
    .prepare('UPDATE lessons SET cover_hash = ?, cover_type = ?, cover_custom = ?, cover_version_id = ? WHERE id = ?')
    .run(hash, type, custom ? 1 : 0, versionId, lessonId);
  return hash;
}
