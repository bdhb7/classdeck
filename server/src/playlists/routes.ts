import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ulid } from 'ulid';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import type { SessionUser } from '../auth/sessions.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound, unauthorized } from '../lib/errors.js';
import { withLabels } from '../lessons/library.js';
import { viewInfo } from '../lessons/routes.js';
import { canAccessLesson, requireLessonAccess, type LessonRow } from '../lessons/service.js';

const ULID = z.string().regex(/^[0-9A-Z]{26}$/);
const idParams = z.object({ id: ULID });
const itemParams = z.object({ id: ULID, itemId: ULID });
const title = z.string().trim().min(1, 'Please give the lesson plan a name.').max(200);
const description = z.string().max(5000);

export const MAX_ITEMS = 100;

interface PlaylistRow {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  created_at: number;
  updated_at: number;
}

interface ItemRow {
  id: string;
  lesson_id: string;
  position: number;
  note: string;
}

function user(req: FastifyRequest) {
  if (!req.session) throw unauthorized();
  return req.session.user;
}

/** Single gate for lesson plans; 404 for anything the user may not see. Sharing (M5) plugs in here. */
export function requirePlaylist(ctx: Ctx, u: SessionUser, id: string, need: 'view' | 'edit' | 'owner'): PlaylistRow {
  const p = ctx.db.prepare('SELECT * FROM playlists WHERE id = ?').get(id) as PlaylistRow | undefined;
  if (!p || p.owner_id !== u.id) throw notFound('Lesson plan not found.');
  void need;
  return p;
}

const touch = (ctx: Ctx, id: string) => ctx.db.prepare('UPDATE playlists SET updated_at = ? WHERE id = ?').run(Date.now(), id);

function items(ctx: Ctx, playlistId: string) {
  return ctx.db.prepare('SELECT id, lesson_id, position, note FROM playlist_items WHERE playlist_id = ? ORDER BY position, created_at').all(playlistId) as ItemRow[];
}

/**
 * Items with what the viewer may see of each lesson. A lesson can be in the trash, or (once sharing exists)
 * no longer shared with the viewer — those items stay in the plan but are skipped when presenting.
 */
function resolveItems(ctx: Ctx, u: SessionUser, playlistId: string) {
  const rows = items(ctx, playlistId);
  const ids = [...new Set(rows.map((r) => r.lesson_id))];
  const lessons = new Map(
    (ids.length
      ? (ctx.db
          .prepare(
            `SELECT l.*, v.size FROM lessons l LEFT JOIN lesson_versions v ON v.id = l.current_version_id WHERE l.id IN (${ids.map(() => '?').join(',')})`,
          )
          .all(...ids) as (LessonRow & { size: number })[])
      : []
    ).map((l) => [l.id, l]),
  );
  return rows.map((r) => {
    const l = lessons.get(r.lesson_id)!;
    const status: 'ok' | 'trashed' | 'unavailable' = !canAccessLesson(ctx, u, l, 'view') ? 'unavailable' : l.deleted_at ? 'trashed' : 'ok';
    return { item: r, lesson: l, status };
  });
}

function playlistDto(p: PlaylistRow) {
  return { id: p.id, title: p.title, description: p.description, createdAt: p.created_at, updatedAt: p.updated_at };
}

export default async function playlistRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db } = ctx;

  /** Appends lessons (after checking the user may view each one). */
  function addLessons(u: SessionUser, playlistId: string, lessonIds: string[]) {
    const count = db.prepare('SELECT COUNT(*) FROM playlist_items WHERE playlist_id = ?').pluck().get(playlistId) as number;
    if (count + lessonIds.length > MAX_ITEMS) throw badRequest(`A lesson plan can hold at most ${MAX_ITEMS} lessons.`, 'too_many_items');
    for (const lid of lessonIds) requireLessonAccess(ctx, u, lid, 'view');
    let pos = ((db.prepare('SELECT MAX(position) FROM playlist_items WHERE playlist_id = ?').pluck().get(playlistId) as number | null) ?? -1) + 1;
    const ins = db.prepare('INSERT INTO playlist_items (id, playlist_id, lesson_id, position, created_at) VALUES (?, ?, ?, ?, ?)');
    const now = Date.now();
    db.transaction(() => {
      for (const lid of lessonIds) ins.run(ulid(), playlistId, lid, pos++, now);
      touch(ctx, playlistId);
    })();
  }

  app.get('/api/playlists', async (req) => {
    const u = user(req);
    const rows = db.prepare('SELECT * FROM playlists WHERE owner_id = ? ORDER BY updated_at DESC').all(u.id) as PlaylistRow[];
    // Up to four covers per plan for the card mosaic.
    const coverStmt = db.prepare(
      `SELECT l.id, l.cover_hash FROM playlist_items i JOIN lessons l ON l.id = i.lesson_id
       WHERE i.playlist_id = ? AND l.deleted_at IS NULL AND l.owner_id = ? ORDER BY i.position LIMIT 4`,
    );
    const countStmt = db.prepare('SELECT COUNT(*) FROM playlist_items WHERE playlist_id = ?');
    return {
      playlists: rows.map((p) => ({
        ...playlistDto(p),
        itemCount: countStmt.pluck().get(p.id) as number,
        covers: (coverStmt.all(p.id, u.id) as { id: string; cover_hash: string | null }[]).map((c) => ({
          lessonId: c.id,
          url: c.cover_hash ? `/api/lessons/${c.id}/cover?v=${c.cover_hash.slice(0, 16)}` : null,
        })),
      })),
    };
  });

  app.post('/api/playlists', async (req) => {
    const u = user(req);
    const body = z.object({ title, description: description.optional(), lessonIds: z.array(ULID).max(MAX_ITEMS).optional() }).parse(req.body);
    const id = ulid();
    const now = Date.now();
    // One transaction: if any lesson is not accessible, no empty plan is left behind.
    db.transaction(() => {
      db.prepare('INSERT INTO playlists (id, owner_id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        id,
        u.id,
        body.title,
        body.description ?? '',
        now,
        now,
      );
      if (body.lessonIds?.length) addLessons(u, id, body.lessonIds);
    })();
    audit(db, { actorId: u.id, action: 'playlist.create', target: id, ip: req.ip });
    return { id };
  });

  app.get('/api/playlists/:id', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const p = requirePlaylist(ctx, u, id, 'view');
    const resolved = resolveItems(ctx, u, id);
    const visible = resolved.filter((r) => r.status !== 'unavailable').map((r) => r.lesson);
    const dtos = new Map(withLabels(ctx, u.id, visible).map((d) => [d.id, d]));
    return {
      playlist: playlistDto(p),
      canEdit: true,
      items: resolved.map(({ item, status, lesson }) => ({
        id: item.id,
        lessonId: item.lesson_id,
        note: item.note,
        status,
        lesson: status === 'unavailable' ? null : dtos.get(lesson.id)!,
      })),
    };
  });

  app.put('/api/playlists/:id', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const body = z.object({ title: title.optional(), description: description.optional() }).parse(req.body);
    const p = requirePlaylist(ctx, u, id, 'edit');
    db.prepare('UPDATE playlists SET title = ?, description = ?, updated_at = ? WHERE id = ?').run(
      body.title ?? p.title,
      body.description ?? p.description,
      Date.now(),
      id,
    );
    return { ok: true };
  });

  app.delete('/api/playlists/:id', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    requirePlaylist(ctx, u, id, 'owner');
    db.prepare('DELETE FROM playlists WHERE id = ?').run(id);
    audit(db, { actorId: u.id, action: 'playlist.delete', target: id, ip: req.ip });
    return { ok: true };
  });

  app.post('/api/playlists/:id/duplicate', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const p = requirePlaylist(ctx, u, id, 'view');
    const newId = ulid();
    const now = Date.now();
    db.transaction(() => {
      db.prepare('INSERT INTO playlists (id, owner_id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        newId,
        u.id,
        `Copy of ${p.title}`.slice(0, 200),
        p.description,
        now,
        now,
      );
      const ins = db.prepare('INSERT INTO playlist_items (id, playlist_id, lesson_id, position, note, created_at) VALUES (?, ?, ?, ?, ?, ?)');
      resolveItems(ctx, u, id)
        .filter((r) => r.status !== 'unavailable')
        .forEach((r, i) => ins.run(ulid(), newId, r.item.lesson_id, i, r.item.note, now));
    })();
    return { id: newId };
  });

  // ---- items ----

  app.post('/api/playlists/:id/items', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const { lessonIds } = z.object({ lessonIds: z.array(ULID).min(1).max(MAX_ITEMS) }).parse(req.body);
    requirePlaylist(ctx, u, id, 'edit');
    addLessons(u, id, lessonIds);
    return { ok: true };
  });

  app.patch('/api/playlists/:id/items/:itemId', async (req) => {
    const u = user(req);
    const { id, itemId } = itemParams.parse(req.params);
    const { note } = z.object({ note: z.string().max(5000) }).parse(req.body);
    requirePlaylist(ctx, u, id, 'edit');
    const r = db.prepare('UPDATE playlist_items SET note = ? WHERE id = ? AND playlist_id = ?').run(note, itemId, id);
    if (!r.changes) throw notFound('Item not found.');
    touch(ctx, id);
    return { ok: true };
  });

  app.delete('/api/playlists/:id/items/:itemId', async (req) => {
    const u = user(req);
    const { id, itemId } = itemParams.parse(req.params);
    requirePlaylist(ctx, u, id, 'edit');
    const r = db.prepare('DELETE FROM playlist_items WHERE id = ? AND playlist_id = ?').run(itemId, id);
    if (!r.changes) throw notFound('Item not found.');
    touch(ctx, id);
    return { ok: true };
  });

  /** Reorders: the body must list every item of the plan exactly once. */
  app.put('/api/playlists/:id/order', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const { itemIds } = z.object({ itemIds: z.array(ULID).max(MAX_ITEMS) }).parse(req.body);
    requirePlaylist(ctx, u, id, 'edit');
    const current = items(ctx, id).map((i) => i.id);
    if (current.length !== itemIds.length || new Set(itemIds).size !== itemIds.length || !itemIds.every((x) => current.includes(x))) {
      throw badRequest('The lesson plan changed in the meantime. Please reload the page.', 'order_mismatch');
    }
    const upd = db.prepare('UPDATE playlist_items SET position = ? WHERE id = ?');
    db.transaction(() => {
      itemIds.forEach((itemId, i) => upd.run(i, itemId));
      touch(ctx, id);
    })();
    return { ok: true };
  });

  // ---- presenting ----

  /** Everything the presenter needs: signed content URLs for each playable lesson, plus the teacher notes. */
  app.get('/api/playlists/:id/present', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const p = requirePlaylist(ctx, u, id, 'view');
    const slides = resolveItems(ctx, u, id)
      .filter((r) => r.status === 'ok')
      .map((r) => ({ itemId: r.item.id, lessonId: r.lesson.id, note: r.item.note, ...viewInfo(ctx, r.lesson) }));
    return { title: p.title, items: slides };
  });
}
