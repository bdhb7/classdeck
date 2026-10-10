import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ulid } from 'ulid';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound, unauthorized } from '../lib/errors.js';
import { schoolLibraryEnabled } from '../lib/settings.js';
import type { SessionUser } from '../auth/sessions.js';
import { assertQuota, duplicateLesson, getLabels, lessonPermission, purgeLesson, requireLessonAccess, type LessonRow } from './service.js';
import { lessonDto } from './routes.js';

const ULID = /^[0-9A-Z]{26}$/;
const idParams = z.object({ id: z.string().regex(ULID) });

const listQuery = z.object({
  scope: z.enum(['mine', 'shared', 'school']).default('mine'),
  q: z.string().trim().max(200).optional(),
  folder: z.union([z.literal('none'), z.string().regex(ULID)]).optional(),
  level: z.string().trim().max(60).optional(),
  skill: z.string().trim().max(60).optional(),
  tag: z.string().trim().max(40).optional(),
  favorite: z.enum(['1', 'true']).optional(),
  sort: z.enum(['updated', 'created', 'title', 'relevance']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(48),
  offset: z.coerce.number().int().min(0).default(0),
});

const folderName = z.string().trim().min(1, 'Please give the folder a name.').max(80);
const folderBody = z.object({ name: folderName, parentId: z.string().regex(ULID).nullish() });

export const TRASH_DAYS = 30;

function user(req: FastifyRequest) {
  if (!req.session) throw unauthorized();
  return req.session.user;
}

/** Turns what the teacher typed into a safe FTS5 query: every word must match, as a prefix ("anim" finds "animals"). */
export function ftsQuery(q: string) {
  const words = q
    .split(/\s+/)
    .map((w) => w.replace(/["*^():{}[\]\\]/g, '').trim())
    .filter(Boolean)
    .slice(0, 10);
  return words.length ? words.map((w) => `"${w}"*`).join(' ') : null;
}

export function requireFolder(ctx: Ctx, userId: string, folderId: string) {
  const f = ctx.db.prepare('SELECT id, parent_id FROM folders WHERE id = ? AND owner_id = ?').get(folderId, userId) as
    | { id: string; parent_id: string | null }
    | undefined;
  if (!f) throw notFound('Folder not found.');
  return f;
}

export function withLabels(ctx: Ctx, user: SessionUser, rows: (LessonRow & { size?: number })[]) {
  const userId = user.id;
  const labels = getLabels(
    ctx,
    rows.map((r) => r.id),
  );
  const favs = new Set(
    rows.length
      ? (ctx.db
          .prepare(`SELECT lesson_id FROM lesson_favorites WHERE user_id = ? AND lesson_id IN (${rows.map(() => '?').join(',')})`)
          .pluck()
          .all(userId, ...rows.map((r) => r.id)) as string[])
      : [],
  );
  const owners = new Map<string, string>();
  const ownerName = ctx.db.prepare('SELECT name FROM users WHERE id = ?').pluck();
  for (const r of rows) if (r.owner_id !== userId && !owners.has(r.owner_id)) owners.set(r.owner_id, ownerName.get(r.owner_id) as string);
  // How my own lessons are shared, so the library can show it at a glance.
  const mine = rows.filter((r) => r.owner_id === userId).map((r) => r.id);
  const marks = mine.map(() => '?').join(',');
  const people = new Map(
    mine.length
      ? (ctx.db.prepare(`SELECT lesson_id, COUNT(*) FROM lesson_shares WHERE lesson_id IN (${marks}) GROUP BY lesson_id`).raw().all(...mine) as [string, number][])
      : [],
  );
  const links = new Set(
    mine.length
      ? (ctx.db
          .prepare(`SELECT lesson_id FROM share_links WHERE lesson_id IN (${marks}) AND (expires_at IS NULL OR expires_at > ?)`)
          .pluck()
          .all(...mine, Date.now()) as string[])
      : [],
  );
  const school = schoolLibraryEnabled(ctx);
  return rows.map((r) => {
    const permission = lessonPermission(ctx, user, r) ?? 'view';
    return {
      ...lessonDto(r),
      ...labels.get(r.id)!,
      favorite: favs.has(r.id),
      // Folders belong to the owner; for others the lesson is simply "shared".
      folderId: permission === 'owner' ? r.folder_id : null,
      permission,
      owner: permission === 'owner' ? null : { id: r.owner_id, name: owners.get(r.owner_id) ?? '' },
      schoolShared: Boolean(r.school_shared_at),
      sharing:
        permission === 'owner'
          ? { people: people.get(r.id) ?? 0, link: links.has(r.id), school: school && Boolean(r.school_shared_at) }
          : null,
    };
  });
}

export default async function libraryRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db } = ctx;

  app.get('/api/lessons', async (req) => {
    const u = user(req);
    const q = listQuery.parse(req.query);
    const where = ['l.deleted_at IS NULL'];
    const params: Record<string, unknown> = { uid: u.id };
    if (q.scope === 'mine' && q.favorite) {
      // Favorites span everything I can see: my lessons, ones shared with me, and the school library.
      where.push(
        `(l.owner_id = @uid OR EXISTS (SELECT 1 FROM lesson_shares s WHERE s.lesson_id = l.id AND s.user_id = @uid)${
          schoolLibraryEnabled(ctx) ? ' OR l.school_shared_at IS NOT NULL' : ''
        })`,
      );
    } else if (q.scope === 'mine') where.push('l.owner_id = @uid');
    else if (q.scope === 'shared') where.push('l.owner_id <> @uid AND EXISTS (SELECT 1 FROM lesson_shares s WHERE s.lesson_id = l.id AND s.user_id = @uid)');
    else {
      if (!schoolLibraryEnabled(ctx)) throw notFound('The school library is turned off.');
      // Only lessons whose owner is still active.
      where.push("l.school_shared_at IS NOT NULL AND EXISTS (SELECT 1 FROM users o WHERE o.id = l.owner_id AND o.status = 'active')");
    }
    if (q.scope !== 'mine' && q.folder) throw badRequest('Folders only apply to your own lessons.');

    const match = q.q ? ftsQuery(q.q) : null;
    if (match) {
      where.push('l.id IN (SELECT lesson_id FROM lessons_fts WHERE lessons_fts MATCH @match)');
      params.match = match;
    }
    if (q.folder === 'none') where.push('l.folder_id IS NULL');
    else if (q.folder) {
      requireFolder(ctx, u.id, q.folder);
      // A folder shows its own lessons and those of its subfolders.
      where.push('(l.folder_id = @folder OR l.folder_id IN (SELECT id FROM folders WHERE parent_id = @folder))');
      params.folder = q.folder;
    }
    if (q.level) {
      where.push('EXISTS (SELECT 1 FROM lesson_levels x WHERE x.lesson_id = l.id AND x.level = @level)');
      params.level = q.level;
    }
    if (q.skill) {
      where.push('EXISTS (SELECT 1 FROM lesson_skills x WHERE x.lesson_id = l.id AND x.skill = @skill)');
      params.skill = q.skill;
    }
    if (q.tag) {
      where.push('EXISTS (SELECT 1 FROM lesson_tags x WHERE x.lesson_id = l.id AND x.tag = @tag)');
      params.tag = q.tag;
    }
    if (q.favorite) where.push('EXISTS (SELECT 1 FROM lesson_favorites x WHERE x.lesson_id = l.id AND x.user_id = @uid)');

    const sort = q.sort ?? (match ? 'relevance' : 'updated');
    const order = {
      updated: 'l.updated_at DESC',
      created: 'l.created_at DESC',
      title: 'l.title COLLATE NOCASE ASC',
      relevance: match
        ? '(SELECT rank FROM lessons_fts WHERE lessons_fts MATCH @match AND lesson_id = l.id) ASC, l.updated_at DESC'
        : 'l.updated_at DESC',
    }[sort];

    const whereSql = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) FROM lessons l WHERE ${whereSql}`).pluck().get(params) as number;
    const rows = db
      .prepare(
        `SELECT l.*, v.size FROM lessons l LEFT JOIN lesson_versions v ON v.id = l.current_version_id
         WHERE ${whereSql} ORDER BY ${order} LIMIT @limit OFFSET @offset`,
      )
      .all({ ...params, limit: q.limit, offset: q.offset }) as (LessonRow & { size: number })[];
    return { total, lessons: withLabels(ctx, u, rows) };
  });

  /** Tags in use (for the filter list and tag suggestions). */
  app.get('/api/tags', async (req) => {
    const u = user(req);
    const tags = db
      .prepare(
        `SELECT t.tag, COUNT(*) AS count FROM lesson_tags t JOIN lessons l ON l.id = t.lesson_id
         WHERE l.owner_id = ? AND l.deleted_at IS NULL GROUP BY t.tag COLLATE NOCASE ORDER BY t.tag COLLATE NOCASE`,
      )
      .all(u.id);
    return { tags };
  });

  // ---- favorites & duplicate ----

  app.put('/api/lessons/:id/favorite', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const { favorite } = z.object({ favorite: z.boolean() }).parse(req.body);
    requireLessonAccess(ctx, u, id, 'view');
    if (favorite) db.prepare('INSERT OR IGNORE INTO lesson_favorites (user_id, lesson_id, created_at) VALUES (?, ?, ?)').run(u.id, id, Date.now());
    else db.prepare('DELETE FROM lesson_favorites WHERE user_id = ? AND lesson_id = ?').run(u.id, id);
    return { ok: true };
  });

  app.post('/api/lessons/:id/duplicate', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const src = requireLessonAccess(ctx, u, id, 'view');
    // A copy of someone else's lesson counts towards your own storage.
    if (src.owner_id !== u.id) assertQuota(ctx, u.id, (db.prepare('SELECT size FROM lesson_versions WHERE id = ?').pluck().get(src.current_version_id) as number) ?? 0);
    const title = (src.owner_id === u.id ? `Copy of ${src.title}` : src.title).slice(0, 200);
    const newId = duplicateLesson(ctx, src, u.id, title, src.owner_id === u.id ? src.folder_id : null);
    audit(db, { actorId: u.id, action: 'lesson.duplicate', target: newId, ip: req.ip, details: { from: id } });
    return { id: newId };
  });

  // ---- folders ----

  app.get('/api/folders', async (req) => {
    const u = user(req);
    const rows = db
      .prepare(
        `SELECT f.id, f.parent_id AS parentId, f.name,
           (SELECT COUNT(*) FROM lessons l WHERE l.deleted_at IS NULL
              AND (l.folder_id = f.id OR l.folder_id IN (SELECT c.id FROM folders c WHERE c.parent_id = f.id))) AS lessonCount
         FROM folders f WHERE f.owner_id = ? ORDER BY f.name COLLATE NOCASE`,
      )
      .all(u.id);
    const unfiled = db.prepare('SELECT COUNT(*) FROM lessons WHERE owner_id = ? AND deleted_at IS NULL AND folder_id IS NULL').pluck().get(u.id);
    return { folders: rows, unfiled };
  });

  app.post('/api/folders', async (req) => {
    const u = user(req);
    const body = folderBody.parse(req.body);
    if (body.parentId) {
      const parent = requireFolder(ctx, u.id, body.parentId);
      if (parent.parent_id) throw badRequest('Folders can only be two levels deep.', 'folder_depth');
    }
    const id = ulid();
    db.prepare('INSERT INTO folders (id, owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?, ?)').run(id, u.id, body.parentId ?? null, body.name, Date.now());
    return { id };
  });

  app.patch('/api/folders/:id', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const { name } = z.object({ name: folderName }).parse(req.body);
    requireFolder(ctx, u.id, id);
    db.prepare('UPDATE folders SET name = ? WHERE id = ?').run(name, id);
    return { ok: true };
  });

  /** Deletes a folder and its subfolders. Lessons inside are kept and become "not in a folder". */
  app.delete('/api/folders/:id', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    requireFolder(ctx, u.id, id);
    db.prepare('DELETE FROM folders WHERE id = ?').run(id);
    return { ok: true };
  });

  // ---- trash ----

  app.get('/api/trash', async (req) => {
    const u = user(req);
    const rows = db
      .prepare(
        `SELECT l.*, v.size FROM lessons l LEFT JOIN lesson_versions v ON v.id = l.current_version_id
         WHERE l.owner_id = ? AND l.deleted_at IS NOT NULL ORDER BY l.deleted_at DESC`,
      )
      .all(u.id) as (LessonRow & { size: number })[];
    return {
      days: TRASH_DAYS,
      lessons: rows.map((r) => ({ ...lessonDto(r), deletedAt: r.deleted_at, purgeAt: r.deleted_at! + TRASH_DAYS * 86400_000 })),
    };
  });

  app.post('/api/trash/:id/restore', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    requireLessonAccess(ctx, u, id, 'owner', { trashed: true });
    db.prepare('UPDATE lessons SET deleted_at = NULL WHERE id = ?').run(id);
    audit(db, { actorId: u.id, action: 'lesson.restore', target: id, ip: req.ip });
    return { ok: true };
  });

  app.delete('/api/trash/:id', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    requireLessonAccess(ctx, u, id, 'owner', { trashed: true });
    purgeLesson(ctx, id);
    audit(db, { actorId: u.id, action: 'lesson.purge', target: id, ip: req.ip });
    return { ok: true };
  });

  app.delete('/api/trash', async (req) => {
    const u = user(req);
    const ids = db.prepare('SELECT id FROM lessons WHERE owner_id = ? AND deleted_at IS NOT NULL').pluck().all(u.id) as string[];
    for (const id of ids) purgeLesson(ctx, id);
    audit(db, { actorId: u.id, action: 'trash.empty', ip: req.ip, details: { count: ids.length } });
    return { ok: true, deleted: ids.length };
  });
}

/** Called by housekeeping: permanently removes lessons that have been in the trash for TRASH_DAYS. */
export function purgeExpiredTrash(ctx: Ctx, now = Date.now()) {
  const ids = ctx.db.prepare('SELECT id FROM lessons WHERE deleted_at IS NOT NULL AND deleted_at < ?').pluck().all(now - TRASH_DAYS * 86400_000) as string[];
  for (const id of ids) purgeLesson(ctx, id);
  return ids.length;
}
