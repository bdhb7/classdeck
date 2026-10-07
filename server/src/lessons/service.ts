import { ulid } from 'ulid';
import type { Ctx } from '../app.js';
import type { SessionUser } from '../auth/sessions.js';
import { HttpError, notFound } from '../lib/errors.js';
import { mimeFor, type Manifest } from '../storage/blobs.js';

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
}

/**
 * The single gate for every lesson read/write. Returns 404 (not 403) for lessons the
 * user can't see, so ids can't be probed. Sharing (M5) plugs in here.
 */
export function requireLessonAccess(ctx: Ctx, user: SessionUser, lessonId: string, need: Access): LessonRow {
  const lesson = ctx.db.prepare('SELECT * FROM lessons WHERE id = ? AND deleted_at IS NULL').get(lessonId) as LessonRow | undefined;
  if (!lesson) throw notFound('Lesson not found.');
  if (lesson.owner_id === user.id) return lesson;
  void need;
  throw notFound('Lesson not found.');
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
  })();
  return id;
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
