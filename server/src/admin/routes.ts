import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import type { SessionUser } from '../auth/sessions.js';
import { destroyUserSessions } from '../auth/sessions.js';
import { DAY, createToken, inviteUrl, resetUrl, type TokenRow } from '../auth/tokens.js';
import { avatarUrl, createUser, emailTaken } from '../auth/users.js';
import { audit } from '../lib/audit.js';
import { HttpError, badRequest, notFound, unauthorized } from '../lib/errors.js';
import { registrationMode, saveSetting, schoolLibraryEnabled, taxonomy } from '../lib/settings.js';
import { simpleEmail } from '../mail/mailer.js';
import { storageUsed } from '../lessons/service.js';

const ULID = z.string().regex(/^[0-9A-Z]{26}$/);
const role = z.enum(['admin', 'teacher']);
const email = z.string().trim().toLowerCase().email().max(200);

function admin(req: FastifyRequest): SessionUser {
  if (!req.session) throw unauthorized();
  if (req.session.user.role !== 'admin') throw new HttpError(403, 'Administrators only.', 'forbidden');
  return req.session.user;
}

const label = z.string().trim().min(1, 'Names can’t be empty.').max(40, 'Names can be at most 40 characters.');
const taxonomyList = z
  .array(z.object({ name: label, from: z.string().max(40).optional() }))
  .max(60)
  .refine((l) => new Set(l.map((x) => x.name.toLowerCase())).size === l.length, 'Each name can only appear once.');

export default async function adminRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db } = ctx;

  const sendInvite = (to: string, by: SessionUser, url: string) =>
    ctx.mailer.send(
      simpleEmail({
        to,
        subject: `${by.name} invited you to ClassDeck`,
        lines: [`${by.name} invited you to ClassDeck, where teachers keep and present their HTML lessons.`, 'The invitation works for 7 days.'],
        buttonText: 'Create your account',
        buttonUrl: url,
      }),
    );
  const sendSetPassword = (to: string, name: string, url: string, isNew: boolean) =>
    ctx.mailer.send(
      simpleEmail({
        to,
        subject: isNew ? 'Your ClassDeck account' : 'Set a new ClassDeck password',
        lines: [
          `Hi ${name},`,
          isNew ? 'An account was created for you on ClassDeck. Choose a password to start using it.' : 'Your administrator sent you a link to set a new password.',
          `The link works for ${isNew ? '7 days' : '3 days'} and can be used once.`,
        ],
        buttonText: 'Set my password',
        buttonUrl: url,
      }),
    );

  app.get('/api/admin/overview', async (req) => {
    admin(req);
    const n = (sql: string) => db.prepare(sql).pluck().get() as number;
    return {
      users: n("SELECT COUNT(*) FROM users WHERE status = 'active'"),
      lockedUsers: n("SELECT COUNT(*) FROM users WHERE status = 'locked'"),
      lessons: n('SELECT COUNT(*) FROM lessons WHERE deleted_at IS NULL'),
      plans: n('SELECT COUNT(*) FROM playlists'),
      storageBytes: n('SELECT COALESCE(SUM(size), 0) FROM blobs'),
      pendingInvites: db.prepare("SELECT COUNT(*) FROM auth_tokens WHERE kind = 'invite' AND used_at IS NULL AND expires_at > ?").pluck().get(Date.now()) as number,
      email: ctx.mailer.enabled,
    };
  });

  // ---- users ----

  app.get('/api/admin/users', async (req) => {
    admin(req);
    const rows = db
      .prepare(
        `SELECT u.id, u.email, u.name, u.role, u.status, u.quota_bytes, u.created_at, u.last_login_at, u.avatar_hash,
           (SELECT COUNT(*) FROM lessons l WHERE l.owner_id = u.id AND l.deleted_at IS NULL) AS lessons
         FROM users u ORDER BY u.name COLLATE NOCASE`,
      )
      .all() as {
      id: string;
      email: string;
      name: string;
      role: string;
      status: string;
      quota_bytes: number;
      created_at: number;
      last_login_at: number | null;
      avatar_hash: string | null;
      lessons: number;
    }[];
    return {
      users: rows.map((r) => ({
        id: r.id,
        email: r.email,
        name: r.name,
        role: r.role,
        status: r.status,
        quotaBytes: r.quota_bytes,
        usedBytes: storageUsed(ctx, r.id),
        lessons: r.lessons,
        createdAt: r.created_at,
        lastLoginAt: r.last_login_at,
        avatarUrl: avatarUrl(r.id, r.avatar_hash),
      })),
    };
  });

  /** Creates an account and returns a one-time "set your password" link (also emailed when asked and possible). */
  app.post('/api/admin/users', async (req) => {
    const me = admin(req);
    const body = z.object({ email, name: z.string().trim().min(1).max(80), role: role.default('teacher'), sendEmail: z.boolean().default(true) }).parse(req.body);
    if (emailTaken(ctx, body.email)) throw badRequest('An account with this email already exists.', 'email_taken');
    const id = await createUser(ctx, { email: body.email, name: body.name, role: body.role, createdBy: me.id, ip: req.ip });
    const url = resetUrl(ctx, createToken(ctx, { kind: 'reset', userId: id, createdBy: me.id, ttlMs: 7 * DAY }));
    const emailed = body.sendEmail && ctx.mailer.enabled;
    if (emailed) sendSetPassword(body.email, body.name, url, true);
    return { id, setPasswordUrl: url, emailed };
  });

  app.patch('/api/admin/users/:id', async (req) => {
    const me = admin(req);
    const { id } = z.object({ id: ULID }).parse(req.params);
    const body = z
      .object({
        name: z.string().trim().min(1).max(80).optional(),
        role: role.optional(),
        status: z.enum(['active', 'locked']).optional(),
        quotaMb: z.number().int().min(10).max(1024 * 1024).optional(),
      })
      .parse(req.body);
    const u = db.prepare('SELECT id, role, status FROM users WHERE id = ?').get(id) as { id: string; role: string; status: string } | undefined;
    if (!u) throw notFound('User not found.');
    if (id === me.id && (body.status === 'locked' || body.role === 'teacher')) {
      throw badRequest('You can’t lock your own account or remove your own admin rights. Ask another administrator.', 'self');
    }
    const losingAdmin = u.role === 'admin' && u.status === 'active' && (body.role === 'teacher' || body.status === 'locked');
    if (losingAdmin && (db.prepare("SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'active'").pluck().get() as number) <= 1) {
      throw badRequest('There must always be at least one active administrator.', 'last_admin');
    }
    db.transaction(() => {
      if (body.name !== undefined) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(body.name, id);
      if (body.role !== undefined) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(body.role, id);
      if (body.quotaMb !== undefined) db.prepare('UPDATE users SET quota_bytes = ? WHERE id = ?').run(body.quotaMb * 1024 * 1024, id);
      if (body.status !== undefined) {
        db.prepare('UPDATE users SET status = ? WHERE id = ?').run(body.status, id);
        if (body.status === 'locked') destroyUserSessions(db, id); // signed out everywhere, immediately
      }
    })();
    audit(db, { actorId: me.id, action: 'admin.user_update', target: id, ip: req.ip, details: body });
    return { ok: true };
  });

  app.post('/api/admin/users/:id/reset-link', async (req) => {
    const me = admin(req);
    const { id } = z.object({ id: ULID }).parse(req.params);
    const { sendEmail } = z.object({ sendEmail: z.boolean().default(true) }).parse(req.body ?? {});
    const u = db.prepare('SELECT id, email, name FROM users WHERE id = ?').get(id) as { id: string; email: string; name: string } | undefined;
    if (!u) throw notFound('User not found.');
    const url = resetUrl(ctx, createToken(ctx, { kind: 'reset', userId: id, createdBy: me.id, ttlMs: 3 * DAY }));
    const emailed = sendEmail && ctx.mailer.enabled;
    if (emailed) sendSetPassword(u.email, u.name, url, false);
    audit(db, { actorId: me.id, action: 'admin.password_reset_link', target: id, ip: req.ip, details: { emailed } });
    return { url, emailed };
  });

  // ---- invitations ----

  app.get('/api/admin/invites', async (req) => {
    admin(req);
    const rows = db
      .prepare(
        `SELECT t.*, u.name AS created_by_name FROM auth_tokens t LEFT JOIN users u ON u.id = t.created_by
         WHERE t.kind = 'invite' ORDER BY t.created_at DESC LIMIT 100`,
      )
      .all() as (TokenRow & { created_by_name: string | null })[];
    const now = Date.now();
    return {
      invites: rows.map((r) => ({
        id: r.token_hash,
        email: r.email,
        role: r.role,
        createdBy: r.created_by_name,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
        status: r.used_at ? 'used' : r.expires_at < now ? 'expired' : 'pending',
      })),
    };
  });

  app.post('/api/admin/invites', async (req) => {
    const me = admin(req);
    const body = z.object({ email: email.optional().or(z.literal('').transform(() => undefined)), role: role.default('teacher'), sendEmail: z.boolean().default(true) }).parse(req.body);
    if (body.email && emailTaken(ctx, body.email)) throw badRequest('An account with this email already exists.', 'email_taken');
    const raw = createToken(ctx, { kind: 'invite', email: body.email ?? null, role: body.role, createdBy: me.id, ttlMs: 7 * DAY });
    const url = inviteUrl(ctx, raw);
    const emailed = Boolean(body.email && body.sendEmail && ctx.mailer.enabled);
    if (emailed) sendInvite(body.email!, me, url);
    audit(db, { actorId: me.id, action: 'admin.invite', target: body.email ?? null, ip: req.ip, details: { role: body.role, emailed } });
    return { url, emailed };
  });

  app.delete('/api/admin/invites/:id', async (req) => {
    const me = admin(req);
    const { id } = z.object({ id: z.string().regex(/^[a-f0-9]{64}$/) }).parse(req.params);
    const r = db.prepare("DELETE FROM auth_tokens WHERE token_hash = ? AND kind = 'invite' AND used_at IS NULL").run(id);
    if (!r.changes) throw notFound('Invitation not found.');
    audit(db, { actorId: me.id, action: 'admin.invite_revoke', ip: req.ip });
    return { ok: true };
  });

  // ---- settings ----

  app.get('/api/admin/settings', async (req) => {
    admin(req);
    return { registrationMode: registrationMode(ctx), schoolLibrary: schoolLibraryEnabled(ctx), ...taxonomy(ctx) };
  });

  app.put('/api/admin/settings', async (req) => {
    const me = admin(req);
    const body = z.object({ registrationMode: z.enum(['open', 'invite']).optional(), schoolLibrary: z.boolean().optional() }).parse(req.body);
    if (body.registrationMode) saveSetting(ctx, 'registration_mode', body.registrationMode);
    if (body.schoolLibrary !== undefined) saveSetting(ctx, 'school_library', String(body.schoolLibrary));
    audit(db, { actorId: me.id, action: 'admin.settings', ip: req.ip, details: body });
    return { ok: true };
  });

  /**
   * Replaces the level/skill lists. Each entry may carry `from` (its old name): lessons labelled with
   * the old name are relabelled. Names that disappear are removed from every lesson.
   */
  app.put('/api/admin/taxonomy', async (req) => {
    const me = admin(req);
    const body = z.object({ levels: taxonomyList, skills: taxonomyList }).parse(req.body);
    const current = taxonomy(ctx);
    const changes = { renamed: 0, removed: 0 };
    db.transaction(() => {
      for (const [list, prev, table, col] of [
        [body.levels, current.levels, 'lesson_levels', 'level'],
        [body.skills, current.skills, 'lesson_skills', 'skill'],
      ] as const) {
        const kept = new Set<string>();
        for (const item of list) {
          if (item.from && prev.includes(item.from) && item.from !== item.name) {
            // Lessons that already have the new name just lose the old one.
            db.prepare(`DELETE FROM ${table} WHERE ${col} = ? AND lesson_id IN (SELECT lesson_id FROM ${table} WHERE ${col} = ?)`).run(item.from, item.name);
            changes.renamed += db.prepare(`UPDATE ${table} SET ${col} = ? WHERE ${col} = ?`).run(item.name, item.from).changes;
            kept.add(item.from);
          }
          kept.add(item.name);
        }
        for (const old of prev) if (!kept.has(old)) changes.removed += db.prepare(`DELETE FROM ${table} WHERE ${col} = ?`).run(old).changes;
      }
      saveSetting(ctx, 'taxonomy', JSON.stringify({ levels: body.levels.map((x) => x.name), skills: body.skills.map((x) => x.name) }));
    })();
    audit(db, { actorId: me.id, action: 'admin.taxonomy', ip: req.ip, details: changes });
    return { ok: true, ...changes };
  });

  // ---- activity log ----

  app.get('/api/admin/audit', async (req) => {
    admin(req);
    const q = z
      .object({
        userId: ULID.optional(),
        action: z.string().max(60).optional(),
        before: z.coerce.number().int().optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      })
      .parse(req.query);
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.userId) where.push('a.actor_id = ?'), params.push(q.userId);
    if (q.action) where.push('a.action LIKE ?'), params.push(`${q.action.replace(/[%_]/g, '')}%`);
    if (q.before) where.push('a.id < ?'), params.push(q.before);
    const rows = db
      .prepare(
        `SELECT a.id, a.at, a.action, a.target, a.ip, a.details, u.name AS actor_name, u.email AS actor_email
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.id DESC LIMIT ?`,
      )
      .all(...params, q.limit) as { id: number; at: number; action: string; target: string | null; ip: string | null; details: string | null; actor_name: string | null; actor_email: string | null }[];
    return {
      entries: rows.map((r) => ({ ...r, details: r.details ? JSON.parse(r.details) : null })),
      next: rows.length === q.limit ? rows[rows.length - 1].id : null,
    };
  });

}
