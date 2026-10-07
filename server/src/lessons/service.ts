import { ulid } from 'ulid';
import type { Ctx } from '../app.js';
import type { SessionUser } from '../auth/sessions.js';
import { notFound } from '../lib/errors.js';
import type { Manifest } from '../storage/blobs.js';

export type Access = 'view' | 'edit' | 'owner';

export interface LessonRow {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  display_mode: 'responsive' | 'fit' | 'fill';
  current_version_id: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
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

export function singleFileManifest(ctx: Ctx, html: string): { manifest: Manifest; size: number } {
  const buf = Buffer.from(html, 'utf8');
  const h = ctx.blobs.put(buf);
  return {
    manifest: { entry: 'index.html', files: { 'index.html': { h, s: buf.length, t: 'text/html; charset=utf-8' } } },
    size: buf.length,
  };
}

export function createLesson(
  ctx: Ctx,
  ownerId: string,
  data: { title: string; description?: string; displayMode?: LessonRow['display_mode'] },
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
    db.prepare(
      'DELETE FROM lesson_versions WHERE lesson_id = ? AND n <= ?',
    ).run(lessonId, n - ctx.cfg.versionKeep);
  })();
  return vid;
}

export function currentManifest(ctx: Ctx, lesson: LessonRow): Manifest {
  const row = ctx.db.prepare('SELECT manifest FROM lesson_versions WHERE id = ?').pluck().get(lesson.current_version_id) as string | undefined;
  if (!row) throw notFound('Lesson content not found.');
  return JSON.parse(row) as Manifest;
}

/** Returns the entry HTML when the lesson is a single file (editable as text), otherwise null. */
export function readEntrySource(ctx: Ctx, manifest: Manifest): string | null {
  const keys = Object.keys(manifest.files);
  if (keys.length !== 1) return null;
  return ctx.blobs.read(manifest.files[manifest.entry].h).toString('utf8');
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
