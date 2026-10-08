import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ulid } from 'ulid';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import type { SessionUser } from '../auth/sessions.js';
import { audit } from '../lib/audit.js';
import { HttpError, badRequest, notFound, unauthorized } from '../lib/errors.js';
import { simpleEmail } from '../mail/mailer.js';
import { viewInfo } from '../lessons/routes.js';
import { canAccessLesson, requireLessonAccess, type LessonRow } from '../lessons/service.js';
import { requirePlaylist } from '../playlists/routes.js';
import { schoolLibraryEnabled } from '../lib/settings.js';

const ULID = z.string().regex(/^[0-9A-Z]{26}$/);
const idParams = z.object({ id: ULID });
const permission = z.enum(['view', 'edit']);
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const linkBody = z.object({ expiresInDays: z.number().int().min(1).max(365).nullable().default(null) });

function user(req: FastifyRequest) {
  if (!req.session) throw unauthorized();
  return req.session.user;
}

export const publicLinkUrl = (ctx: Ctx, token: string) => `${ctx.cfg.appOrigin}/s/${token}`;

/** Hides public-link tokens in request logs (they are passwords for whoever holds the link). */
export const redactTokens = (url: string) =>
  url.replace(/\/(s|api\/public|join|reset|api\/auth\/invite|api\/auth\/reset)\/[A-Za-z0-9_-]{20,}/g, '/$1/[token]');

interface LinkRow {
  token: string;
  lesson_id: string | null;
  playlist_id: string | null;
  created_by: string;
  created_at: number;
  expires_at: number | null;
}

const linkDto = (ctx: Ctx, l: LinkRow | undefined) => (l ? { url: publicLinkUrl(ctx, l.token), createdAt: l.created_at, expiresAt: l.expires_at } : null);

export function notify(ctx: Ctx, userId: string, kind: string, data: Record<string, unknown>) {
  ctx.db.prepare('INSERT INTO notifications (id, user_id, kind, data, created_at) VALUES (?, ?, ?, ?, ?)').run(ulid(), userId, kind, JSON.stringify(data), Date.now());
}

export default async function sharingRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, cfg } = ctx;

  /** Creates (or replaces, which invalidates the old URL) the public link of a lesson or plan. */
  function makeLink(u: SessionUser, target: { lessonId?: string; playlistId?: string }, expiresInDays: number | null) {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    db.transaction(() => {
      if (target.lessonId) db.prepare('DELETE FROM share_links WHERE lesson_id = ?').run(target.lessonId);
      else db.prepare('DELETE FROM share_links WHERE playlist_id = ?').run(target.playlistId);
      db.prepare('INSERT INTO share_links (token, lesson_id, playlist_id, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        token,
        target.lessonId ?? null,
        target.playlistId ?? null,
        u.id,
        now,
        expiresInDays ? now + expiresInDays * 86400_000 : null,
      );
    })();
    return db.prepare('SELECT * FROM share_links WHERE token = ?').get(token) as LinkRow;
  }

  // ---- sharing a lesson with people ----

  app.get('/api/lessons/:id/shares', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const lesson = requireLessonAccess(ctx, u, id, 'owner');
    const people = db
      .prepare(
        `SELECT s.user_id AS userId, u.name, u.email, s.permission, s.created_at AS sharedAt FROM lesson_shares s
         JOIN users u ON u.id = s.user_id WHERE s.lesson_id = ? ORDER BY u.name COLLATE NOCASE`,
      )
      .all(id);
    const link = db.prepare('SELECT * FROM share_links WHERE lesson_id = ?').get(id) as LinkRow | undefined;
    return {
      people,
      link: linkDto(ctx, link),
      schoolLibrary: schoolLibraryEnabled(ctx),
      schoolShared: Boolean(lesson.school_shared_at),
    };
  });

  app.post('/api/lessons/:id/shares', { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } }, async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const body = z.object({ email: z.string().trim().toLowerCase().email().max(200), permission }).parse(req.body);
    const lesson = requireLessonAccess(ctx, u, id, 'owner');
    const target = db.prepare("SELECT id, name, email FROM users WHERE email = ? AND status = 'active'").get(body.email) as
      | { id: string; name: string; email: string }
      | undefined;
    if (!target) throw notFound('There is no ClassDeck account with this email. Ask them to sign up first, or ask your administrator to invite them.');
    if (target.id === u.id) throw badRequest('This is your own lesson.');
    const existed = db.prepare('SELECT 1 FROM lesson_shares WHERE lesson_id = ? AND user_id = ?').get(id, target.id);
    db.prepare(
      `INSERT INTO lesson_shares (lesson_id, user_id, permission, created_by, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(lesson_id, user_id) DO UPDATE SET permission = excluded.permission`,
    ).run(id, target.id, body.permission, u.id, Date.now());
    audit(db, { actorId: u.id, action: 'share.add', target: id, ip: req.ip, details: { with: target.id, permission: body.permission } });
    if (!existed) {
      notify(ctx, target.id, 'lesson_shared', { lessonId: id, title: lesson.title, by: u.name, permission: body.permission });
      ctx.mailer.send(
        simpleEmail({
          to: target.email,
          subject: `${u.name} shared “${lesson.title}” with you`,
          lines: [
            `Hi ${target.name},`,
            `${u.name} shared the lesson “${lesson.title}” with you on ClassDeck. You can ${body.permission === 'edit' ? 'view, present and edit' : 'view and present'} it.`,
          ],
          buttonText: 'Open the lesson',
          buttonUrl: `${cfg.appOrigin}/lessons/${id}`,
        }),
      );
    }
    return { ok: true, user: { userId: target.id, name: target.name, email: target.email, permission: body.permission } };
  });

  app.patch('/api/lessons/:id/shares/:userId', async (req) => {
    const u = user(req);
    const { id, userId } = z.object({ id: ULID, userId: ULID }).parse(req.params);
    const { permission: p } = z.object({ permission }).parse(req.body);
    requireLessonAccess(ctx, u, id, 'owner');
    const r = db.prepare('UPDATE lesson_shares SET permission = ? WHERE lesson_id = ? AND user_id = ?').run(p, id, userId);
    if (!r.changes) throw notFound();
    audit(db, { actorId: u.id, action: 'share.change', target: id, ip: req.ip, details: { with: userId, permission: p } });
    return { ok: true };
  });

  /** The owner removes someone, or a recipient removes the lesson from their own "Shared with me". */
  app.delete('/api/lessons/:id/shares/:userId', async (req) => {
    const u = user(req);
    const { id, userId } = z.object({ id: ULID, userId: ULID }).parse(req.params);
    if (userId !== u.id) requireLessonAccess(ctx, u, id, 'owner');
    const r = db.prepare('DELETE FROM lesson_shares WHERE lesson_id = ? AND user_id = ?').run(id, userId);
    if (!r.changes) throw notFound();
    db.prepare('DELETE FROM lesson_favorites WHERE lesson_id = ? AND user_id = ?').run(id, userId);
    audit(db, { actorId: u.id, action: userId === u.id ? 'share.leave' : 'share.remove', target: id, ip: req.ip, details: { with: userId } });
    return { ok: true };
  });

  // ---- school library ----

  app.put('/api/lessons/:id/school', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const { published } = z.object({ published: z.boolean() }).parse(req.body);
    requireLessonAccess(ctx, u, id, 'owner');
    if (!schoolLibraryEnabled(ctx)) throw new HttpError(403, 'The school library is turned off.', 'school_library_off');
    db.prepare('UPDATE lessons SET school_shared_at = ? WHERE id = ?').run(published ? Date.now() : null, id);
    audit(db, { actorId: u.id, action: published ? 'school.publish' : 'school.unpublish', target: id, ip: req.ip });
    return { ok: true };
  });

  // ---- public links ----

  app.post('/api/lessons/:id/link', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const { expiresInDays } = linkBody.parse(req.body ?? {});
    requireLessonAccess(ctx, u, id, 'owner');
    const link = makeLink(u, { lessonId: id }, expiresInDays);
    audit(db, { actorId: u.id, action: 'link.create', target: id, ip: req.ip, details: { expiresInDays } });
    return { link: linkDto(ctx, link) };
  });

  app.delete('/api/lessons/:id/link', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    requireLessonAccess(ctx, u, id, 'owner');
    db.prepare('DELETE FROM share_links WHERE lesson_id = ?').run(id);
    audit(db, { actorId: u.id, action: 'link.revoke', target: id, ip: req.ip });
    return { ok: true };
  });

  app.get('/api/playlists/:id/link', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    requirePlaylist(ctx, u, id, 'owner');
    return { link: linkDto(ctx, db.prepare('SELECT * FROM share_links WHERE playlist_id = ?').get(id) as LinkRow | undefined) };
  });

  app.post('/api/playlists/:id/link', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const { expiresInDays } = linkBody.parse(req.body ?? {});
    requirePlaylist(ctx, u, id, 'owner');
    const link = makeLink(u, { playlistId: id }, expiresInDays);
    audit(db, { actorId: u.id, action: 'link.create', target: id, ip: req.ip, details: { playlist: true, expiresInDays } });
    return { link: linkDto(ctx, link) };
  });

  app.delete('/api/playlists/:id/link', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    requirePlaylist(ctx, u, id, 'owner');
    db.prepare('DELETE FROM share_links WHERE playlist_id = ?').run(id);
    audit(db, { actorId: u.id, action: 'link.revoke', target: id, ip: req.ip, details: { playlist: true } });
    return { ok: true };
  });

  /**
   * What a public link shows — no sign-in. Access is re-checked against the link creator every time, so
   * locking the creator, trashing the lesson or losing access stops the link immediately. Teacher notes are never included.
   */
  app.get('/api/public/:token', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const { token } = req.params as { token: string };
    const gone = () => notFound('This link has expired or was turned off. Ask your teacher for a new one.');
    if (!TOKEN_RE.test(token)) throw gone();
    const link = db.prepare('SELECT * FROM share_links WHERE token = ?').get(token) as LinkRow | undefined;
    if (!link || (link.expires_at !== null && link.expires_at < Date.now())) throw gone();
    const creator = db.prepare("SELECT id, email, name, role, status FROM users WHERE id = ? AND status = 'active'").get(link.created_by) as
      | SessionUser
      | undefined;
    if (!creator) throw gone();

    const lessonRow = (lid: string) =>
      db.prepare('SELECT * FROM lessons WHERE id = ? AND deleted_at IS NULL').get(lid) as LessonRow | undefined;

    if (link.lesson_id) {
      const l = lessonRow(link.lesson_id);
      if (!l || !canAccessLesson(ctx, creator, l, 'view')) throw gone();
      const v = viewInfo(ctx, l);
      return { kind: 'lesson', title: l.title, expiresAt: link.expires_at, items: [{ itemId: l.id, lessonId: l.id, ...v }] };
    }
    const p = db.prepare('SELECT id, title, owner_id FROM playlists WHERE id = ?').get(link.playlist_id) as { id: string; title: string; owner_id: string } | undefined;
    if (!p || p.owner_id !== creator.id) throw gone();
    const rows = db.prepare('SELECT id, lesson_id FROM playlist_items WHERE playlist_id = ? ORDER BY position, created_at').all(p.id) as { id: string; lesson_id: string }[];
    const items = rows.flatMap((r) => {
      const l = lessonRow(r.lesson_id);
      return l && canAccessLesson(ctx, creator, l, 'view') ? [{ itemId: r.id, lessonId: l.id, ...viewInfo(ctx, l) }] : [];
    });
    return { kind: 'playlist', title: p.title, expiresAt: link.expires_at, items };
  });

  // ---- notifications ----

  app.get('/api/notifications', async (req) => {
    const u = user(req);
    const rows = db.prepare('SELECT id, kind, data, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30').all(u.id) as {
      id: string;
      kind: string;
      data: string;
      created_at: number;
      read_at: number | null;
    }[];
    const unread = db.prepare('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL').pluck().get(u.id) as number;
    return { unread, items: rows.map((r) => ({ id: r.id, kind: r.kind, data: JSON.parse(r.data), createdAt: r.created_at, read: r.read_at !== null })) };
  });

  app.post('/api/notifications/read', async (req) => {
    const u = user(req);
    db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(Date.now(), u.id);
    return { ok: true };
  });
}
