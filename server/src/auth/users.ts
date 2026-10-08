import crypto from 'node:crypto';
import { ulid } from 'ulid';
import type { Ctx } from '../app.js';
import { audit } from '../lib/audit.js';
import { seedSampleLessons } from '../lessons/seed.js';
import { hashPassword } from './passwords.js';

export async function createUser(
  ctx: Ctx,
  u: { email: string; name: string; password?: string; role: 'admin' | 'teacher'; createdBy?: string | null; ip?: string },
) {
  const id = ulid();
  // Accounts created by an admin get an unguessable password nobody knows; the user sets their own via a link.
  const hash = await hashPassword(u.password ?? crypto.randomBytes(32).toString('base64url'));
  ctx.db
    .prepare('INSERT INTO users (id, email, name, password_hash, role, quota_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, u.email, u.name, hash, u.role, ctx.cfg.defaultQuotaBytes, Date.now());
  audit(ctx.db, { actorId: u.createdBy ?? id, action: u.createdBy ? 'admin.user_create' : 'user.register', target: id, ip: u.ip, details: { role: u.role } });
  if (ctx.cfg.seedSamples) seedSampleLessons(ctx, id);
  return id;
}

export const emailTaken = (ctx: Ctx, email: string) => Boolean(ctx.db.prepare('SELECT 1 FROM users WHERE email = ?').get(email));

export function avatarUrl(id: string, hash: string | null) {
  return hash ? `/api/users/${id}/avatar?v=${hash.slice(0, 12)}` : null;
}
