import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { emailVerificationActive, registrationMode } from '../lib/settings.js';
import { checkCode, getPending, startSignup } from './signup.js';
import { audit } from '../lib/audit.js';
import { HttpError, badRequest, notFound, unauthorized } from '../lib/errors.js';
import { simpleEmail } from '../mail/mailer.js';
import { imageType } from '../lessons/service.js';
import type { Ctx } from '../app.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from './passwords.js';
import { createSession, destroySession, destroyUserSessions } from './sessions.js';
import { createToken, findToken, markTokenUsed, resetUrl } from './tokens.js';
import { avatarUrl, createUser, emailTaken } from './users.js';

const email = z.string().trim().toLowerCase().email().max(200);
export const password = z.string().min(8, 'Password must be at least 8 characters.').max(200);
const name = z.string().trim().min(1, 'Please enter your name.').max(80);

const registerBody = z.object({ email, password, name });
const loginBody = z.object({ email, password: z.string().min(1).max(200) });

// Per-account lockout on top of the per-IP rate limit: 5 failures → 15 min cooldown.
const FAIL_LIMIT = 5;
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const AVATAR_MAX = 1024 * 1024;

export default async function authRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, cfg } = ctx;
  const failures = new Map<string, { count: number; until: number }>();
  const loginRateLimit = { rateLimit: { max: 20, timeWindow: '15 minutes' } };
  const strictRateLimit = { rateLimit: { max: 10, timeWindow: '15 minutes' } };

  /**
   * Sign-up. The first account (the administrator) is created at once. After that, when email
   * confirmation is on, nothing is created yet: a 6-digit code is emailed and the account is made
   * by /api/auth/register/verify.
   */
  app.post('/api/auth/register', { config: loginRateLimit }, async (req, reply) => {
    const body = registerBody.parse(req.body);
    const isFirst = (db.prepare('SELECT COUNT(*) FROM users').pluck().get() as number) === 0;
    if (!isFirst && registrationMode(ctx) !== 'open') {
      throw new HttpError(403, 'Sign-up is closed. Please ask your administrator to create an account for you.', 'registration_closed');
    }
    if (emailTaken(ctx, body.email)) throw badRequest('An account with this email already exists.', 'email_taken');
    if (!isFirst && emailVerificationActive(ctx)) {
      const r = startSignup(ctx, { email: body.email, name: body.name, passwordHash: await hashPassword(body.password), ip: req.ip });
      audit(db, { action: 'auth.signup_code_sent', target: body.email, ip: req.ip });
      return { verify: true, email: body.email, ...r };
    }
    const id = await createUser(ctx, { email: body.email, name: body.name, password: body.password, role: isFirst ? 'admin' : 'teacher', ip: req.ip });
    createSession(db, cfg, reply, req, id);
    return { ok: true };
  });

  app.post('/api/auth/register/verify', { config: loginRateLimit }, async (req, reply) => {
    const body = z.object({ email, code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6 digits from the email.') }).parse(req.body);
    const p = checkCode(ctx, body.email, body.code);
    // Someone may have created this account in the meantime (e.g. an administrator).
    if (emailTaken(ctx, p.email)) throw badRequest('An account with this email already exists.', 'email_taken');
    if (registrationMode(ctx) !== 'open') throw new HttpError(403, 'Sign-up is closed. Please ask your administrator to create an account for you.', 'registration_closed');
    const id = await createUser(ctx, { email: p.email, name: p.name, passwordHash: p.password_hash, role: 'teacher', ip: req.ip, emailVerified: true });
    createSession(db, cfg, reply, req, id);
    return { ok: true };
  });

  app.post('/api/auth/register/resend', { config: loginRateLimit }, async (req) => {
    const body = z.object({ email }).parse(req.body);
    const p = getPending(ctx, body.email);
    if (!p) throw badRequest('This sign-up has expired. Please fill in the form again.', 'signup_expired');
    const r = startSignup(ctx, { email: p.email, name: p.name, passwordHash: p.password_hash, ip: req.ip });
    audit(db, { action: 'auth.signup_code_sent', target: p.email, ip: req.ip, details: { resend: true } });
    return { ok: true, ...r };
  });

  /** Always answers the same way, so it can't be used to find out which emails have accounts. */
  app.post('/api/auth/forgot', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (req) => {
    const body = z.object({ email }).parse(req.body);
    const u = db.prepare("SELECT id, name, email FROM users WHERE email = ? AND status = 'active'").get(body.email) as
      | { id: string; name: string; email: string }
      | undefined;
    if (u) {
      const raw = createToken(ctx, { kind: 'reset', userId: u.id, ttlMs: 3600_000 });
      ctx.mailer.send(
        simpleEmail({
          to: u.email,
          subject: 'Reset your ClassDeck password',
          lines: [`Hi ${u.name},`, 'Someone (hopefully you) asked to reset your ClassDeck password. The link works for one hour.', 'If it wasn’t you, ignore this email.'],
          buttonText: 'Choose a new password',
          buttonUrl: resetUrl(ctx, raw),
        }),
      );
      audit(db, { actorId: u.id, action: 'auth.reset_requested', ip: req.ip });
    }
    return { ok: true, email: ctx.mailer.enabled };
  });

  app.get('/api/auth/reset/:token', { config: strictRateLimit }, async (req) => {
    const t = findToken(ctx, (req.params as { token: string }).token, 'reset');
    const u = t && (db.prepare("SELECT email, name FROM users WHERE id = ? AND status = 'active'").get(t.user_id) as { email: string; name: string } | undefined);
    if (!u) throw notFound('This link has expired or was already used. Ask for a new one.');
    return u;
  });

  app.post('/api/auth/reset', { config: strictRateLimit }, async (req, reply) => {
    const body = z.object({ token: z.string().max(100), password }).parse(req.body);
    const t = findToken(ctx, body.token, 'reset');
    const u = t && (db.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'").get(t.user_id) as { id: string } | undefined);
    if (!t || !u) throw badRequest('This link has expired or was already used. Ask for a new one.', 'reset_invalid');
    // The link arrived by email (or from an administrator), so the address is confirmed too.
    db.prepare('UPDATE users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?').run(await hashPassword(body.password), Date.now(), u.id);
    markTokenUsed(ctx, t.token_hash);
    destroyUserSessions(db, u.id);
    failures.clear();
    audit(db, { actorId: u.id, action: 'auth.password_reset', ip: req.ip });
    createSession(db, cfg, reply, req, u.id);
    return { ok: true };
  });

  // ---- my profile ----

  app.put('/api/me', async (req) => {
    if (!req.session) throw unauthorized();
    const body = z.object({ name }).parse(req.body);
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(body.name, req.session.user.id);
    return { ok: true };
  });

  app.post('/api/me/password', { config: strictRateLimit }, async (req) => {
    if (!req.session) throw unauthorized();
    const body = z.object({ current: z.string().min(1).max(200), password }).parse(req.body);
    const hash = db.prepare('SELECT password_hash FROM users WHERE id = ?').pluck().get(req.session.user.id) as string;
    if (!(await verifyPassword(hash, body.current))) throw badRequest('Your current password is not correct.', 'wrong_password');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(body.password), req.session.user.id);
    // Other devices are signed out; this one stays signed in.
    destroyUserSessions(db, req.session.user.id, req.session.tokenHash);
    audit(db, { actorId: req.session.user.id, action: 'auth.password_change', ip: req.ip });
    return { ok: true };
  });

  app.post('/api/me/avatar', async (req) => {
    if (!req.session) throw unauthorized();
    const file = await req.file({ limits: { fileSize: AVATAR_MAX, files: 1 } });
    if (!file) throw badRequest('No image uploaded.');
    const buf = await file.toBuffer();
    if (file.file.truncated) throw badRequest('This image is too large (limit 1 MB).', 'too_large');
    const type = imageType(buf);
    if (!type) throw badRequest('Please choose a PNG, JPEG or WebP image.', 'bad_type');
    db.prepare('UPDATE users SET avatar_hash = ?, avatar_type = ? WHERE id = ?').run(ctx.blobs.put(buf), type, req.session.user.id);
    return { ok: true };
  });

  app.delete('/api/me/avatar', async (req) => {
    if (!req.session) throw unauthorized();
    db.prepare('UPDATE users SET avatar_hash = NULL, avatar_type = NULL WHERE id = ?').run(req.session.user.id);
    return { ok: true };
  });

  app.get('/api/users/:id/avatar', async (req, reply) => {
    if (!req.session) throw unauthorized();
    const { id } = z.object({ id: z.string().regex(/^[0-9A-Z]{26}$/) }).parse(req.params);
    const u = db.prepare('SELECT avatar_hash, avatar_type FROM users WHERE id = ?').get(id) as { avatar_hash: string | null; avatar_type: string | null } | undefined;
    if (!u?.avatar_hash || !u.avatar_type) throw notFound();
    reply.header('Cache-Control', 'private, max-age=31536000, immutable');
    reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
    return reply.type(u.avatar_type).send(ctx.blobs.read(u.avatar_hash));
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
    const u = req.session.user;
    const avatar = db.prepare('SELECT avatar_hash FROM users WHERE id = ?').pluck().get(u.id) as string | null;
    return { user: { ...u, avatarUrl: avatarUrl(u.id, avatar) }, csrfToken: req.session.csrfToken };
  });

  app.get('/api/auth/status', async () => {
    const userCount = db.prepare('SELECT COUNT(*) FROM users').pluck().get() as number;
    const mode = registrationMode(ctx);
    return {
      needsSetup: userCount === 0,
      registrationOpen: userCount === 0 || mode === 'open',
      email: ctx.mailer.enabled,
      emailVerification: userCount > 0 && emailVerificationActive(ctx),
    };
  });
}
