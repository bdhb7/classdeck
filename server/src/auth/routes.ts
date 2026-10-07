import type { FastifyInstance } from 'fastify';
import { ulid } from 'ulid';
import { z } from 'zod';
import { getSetting } from '../db/index.js';
import { audit } from '../lib/audit.js';
import { HttpError, badRequest, unauthorized } from '../lib/errors.js';
import type { Ctx } from '../app.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from './passwords.js';
import { createSession, destroySession } from './sessions.js';
import { seedSampleLessons } from '../lessons/seed.js';

const email = z.string().trim().toLowerCase().email().max(200);
const password = z.string().min(8, 'Password must be at least 8 characters.').max(200);

const registerBody = z.object({ email, password, name: z.string().trim().min(1).max(80) });
const loginBody = z.object({ email, password: z.string().min(1).max(200) });

// Per-account lockout on top of the per-IP rate limit: 5 failures → 15 min cooldown.
const FAIL_LIMIT = 5;
const FAIL_WINDOW_MS = 15 * 60 * 1000;

export default async function authRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, cfg } = ctx;
  const failures = new Map<string, { count: number; until: number }>();
  const loginRateLimit = { rateLimit: { max: 20, timeWindow: '15 minutes' } };

  app.post('/api/auth/register', { config: loginRateLimit }, async (req, reply) => {
    const body = registerBody.parse(req.body);
    const userCount = db.prepare('SELECT COUNT(*) FROM users').pluck().get() as number;
    const isFirst = userCount === 0;
    const mode = getSetting(db, 'registration_mode') ?? cfg.registrationMode;
    if (!isFirst && mode !== 'open') {
      throw new HttpError(403, 'Sign-up is closed. Please ask your administrator for an invitation.', 'registration_closed');
    }
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(body.email)) {
      throw badRequest('An account with this email already exists.', 'email_taken');
    }
    const id = ulid();
    const hash = await hashPassword(body.password);
    db.prepare(
      'INSERT INTO users (id, email, name, password_hash, role, quota_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(id, body.email, body.name, hash, isFirst ? 'admin' : 'teacher', cfg.defaultQuotaBytes, Date.now());
    audit(db, { actorId: id, action: 'user.register', target: id, ip: req.ip, details: { admin: isFirst } });
    if (cfg.seedSamples) seedSampleLessons(ctx, id);
    createSession(db, cfg, reply, req, id);
    return { ok: true };
  });

  app.post('/api/auth/login', { config: loginRateLimit }, async (req, reply) => {
    const body = loginBody.parse(req.body);
    const f = failures.get(body.email);
    if (f && f.count >= FAIL_LIMIT && f.until > Date.now()) {
      throw new HttpError(429, 'Too many failed attempts. Please wait 15 minutes and try again.', 'locked_out');
    }
    const user = db.prepare('SELECT id, password_hash, status FROM users WHERE email = ?').get(body.email) as
      | { id: string; password_hash: string; status: string }
      | undefined;
    const ok = user ? await verifyPassword(user.password_hash, body.password) : (await burnPasswordCheck(body.password), false);
    if (!user || !ok) {
      const prev = f && f.until > Date.now() ? f.count : 0;
      failures.set(body.email, { count: prev + 1, until: Date.now() + FAIL_WINDOW_MS });
      audit(db, { actorId: user?.id, action: 'auth.login_failed', target: body.email, ip: req.ip });
      throw unauthorized('Email or password is incorrect.');
    }
    if (user.status !== 'active') {
      audit(db, { actorId: user.id, action: 'auth.login_locked', ip: req.ip });
      throw new HttpError(403, 'This account is locked. Please contact your administrator.', 'account_locked');
    }
    failures.delete(body.email);
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(Date.now(), user.id);
    audit(db, { actorId: user.id, action: 'auth.login', ip: req.ip });
    createSession(db, cfg, reply, req, user.id);
    return { ok: true };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    destroySession(db, cfg, reply, req.session);
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    if (!req.session) throw unauthorized();
    return { user: req.session.user, csrfToken: req.session.csrfToken };
  });

  app.get('/api/auth/status', async () => {
    const userCount = db.prepare('SELECT COUNT(*) FROM users').pluck().get() as number;
    const mode = getSetting(db, 'registration_mode') ?? cfg.registrationMode;
    return { needsSetup: userCount === 0, registrationOpen: userCount === 0 || mode === 'open' };
  });
}
