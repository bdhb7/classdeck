import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from '../config.js';
import type { DB } from '../db/index.js';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'teacher';
  status: 'active' | 'locked';
}

export interface Session {
  tokenHash: string;
  csrfToken: string;
  user: SessionUser;
}

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const REFRESH_AFTER_MS = 24 * 3600 * 1000;

// `__Host-` guarantees Secure + Path=/ + no Domain, so the cookie can never reach the content subdomain.
export const cookieName = (cfg: Config) => (cfg.secureCookies ? '__Host-cd_session' : 'cd_session');

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export function createSession(db: DB, cfg: Config, reply: FastifyReply, req: FastifyRequest, userId: string) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(sha256(token), userId, crypto.randomBytes(24).toString('base64url'), now, now + SESSION_TTL_MS, req.ip, req.headers['user-agent']?.slice(0, 300) ?? null);
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, userId);
  reply.setCookie(cookieName(cfg), token, {
    httpOnly: true,
    secure: cfg.secureCookies,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export function loadSession(db: DB, cfg: Config, req: FastifyRequest): Session | null {
  const token = req.cookies[cookieName(cfg)];
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT s.token_hash, s.csrf_token, s.expires_at, u.id, u.email, u.name, u.role, u.status
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    )
    .get(sha256(token)) as
    | { token_hash: string; csrf_token: string; expires_at: number; id: string; email: string; name: string; role: 'admin' | 'teacher'; status: 'active' | 'locked' }
    | undefined;
  if (!row) return null;
  const now = Date.now();
  if (row.expires_at < now || row.status !== 'active') {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(row.token_hash);
    return null;
  }
  // Sliding expiry, written at most once a day.
  if (row.expires_at - now < SESSION_TTL_MS - REFRESH_AFTER_MS) {
    db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(now + SESSION_TTL_MS, row.token_hash);
  }
  return {
    tokenHash: row.token_hash,
    csrfToken: row.csrf_token,
    user: { id: row.id, email: row.email, name: row.name, role: row.role, status: row.status },
  };
}

export function destroySession(db: DB, cfg: Config, reply: FastifyReply, session: Session | null) {
  if (session) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(session.tokenHash);
  reply.clearCookie(cookieName(cfg), { path: '/', secure: cfg.secureCookies, httpOnly: true, sameSite: 'lax' });
}

/** Signs a user out everywhere (optionally keeping the current session). */
export function destroyUserSessions(db: DB, userId: string, keepTokenHash?: string) {
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash IS NOT ?').run(userId, keepTokenHash ?? null);
}
