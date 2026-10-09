import crypto from 'node:crypto';
import type { Ctx } from '../app.js';

export type TokenKind = 'invite' | 'reset';

export interface TokenRow {
  token_hash: string;
  kind: TokenKind;
  user_id: string | null;
  email: string | null;
  role: 'admin' | 'teacher' | null;
  created_by: string | null;
  created_at: number;
  expires_at: number;
  used_at: number | null;
}

export const DAY = 86400_000;
export const hashToken = (raw: string) => crypto.createHash('sha256').update(raw).digest('hex');
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Creates a one-time token and returns the raw value (only its hash is stored). */
export function createToken(
  ctx: Ctx,
  t: { kind: TokenKind; userId?: string; email?: string | null; role?: 'admin' | 'teacher'; createdBy?: string | null; ttlMs: number },
) {
  const raw = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  // A new password link replaces any older unused one for the same user.
  if (t.kind === 'reset' && t.userId) ctx.db.prepare("DELETE FROM auth_tokens WHERE kind = 'reset' AND user_id = ? AND used_at IS NULL").run(t.userId);
  ctx.db
    .prepare('INSERT INTO auth_tokens (token_hash, kind, user_id, email, role, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(hashToken(raw), t.kind, t.userId ?? null, t.email ?? null, t.role ?? null, t.createdBy ?? null, now, now + t.ttlMs);
  return raw;
}

/** Returns the token if it exists, has the right kind, is unused and unexpired. */
export function findToken(ctx: Ctx, raw: string, kind: TokenKind): TokenRow | null {
  if (!TOKEN_RE.test(raw)) return null;
  const row = ctx.db.prepare('SELECT * FROM auth_tokens WHERE token_hash = ?').get(hashToken(raw)) as TokenRow | undefined;
  if (!row || row.kind !== kind || row.used_at !== null || row.expires_at < Date.now()) return null;
  return row;
}

export const markTokenUsed = (ctx: Ctx, hash: string) => ctx.db.prepare('UPDATE auth_tokens SET used_at = ? WHERE token_hash = ?').run(Date.now(), hash);

export const inviteUrl = (ctx: Ctx, raw: string) => `${ctx.cfg.appOrigin}/join/${raw}`;
export const resetUrl = (ctx: Ctx, raw: string) => `${ctx.cfg.appOrigin}/reset/${raw}`;
