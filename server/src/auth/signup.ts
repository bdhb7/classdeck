import crypto from 'node:crypto';
import type { Ctx } from '../app.js';
import { HttpError, badRequest } from '../lib/errors.js';
import { simpleEmail } from '../mail/mailer.js';

// Email confirmation at sign-up: a 6-digit code, valid for 10 minutes, at most 5 wrong guesses,
// a new code at most once a minute and 5 times an hour per address.
export const CODE_TTL_MS = 10 * 60_000;
export const MAX_ATTEMPTS = 5;
export const RESEND_COOLDOWN_MS = 60_000;
const MAX_SENDS_PER_HOUR = 5;
const PENDING_TTL_MS = 24 * 3600_000;

export interface PendingSignup {
  email: string;
  name: string;
  password_hash: string;
  code_hash: string;
  attempts: number;
  code_expires_at: number;
  last_sent_at: number;
  sends_window_start: number;
  sends_in_window: number;
  created_at: number;
}

/** Keyed hash: a leaked database doesn't let anyone check the 1,000,000 possible codes offline. */
const codeHash = (ctx: Ctx, email: string, code: string) => crypto.createHmac('sha256', ctx.cfg.sessionSecret).update(`${email.toLowerCase()}:${code}`).digest('hex');

export function getPending(ctx: Ctx, email: string): PendingSignup | null {
  const p = ctx.db.prepare('SELECT * FROM pending_signups WHERE email = ?').get(email) as PendingSignup | undefined;
  if (!p || p.created_at < Date.now() - PENDING_TTL_MS) return null;
  return p;
}

/**
 * Stores (or refreshes) a pending sign-up and emails a fresh code.
 * Throws 429 if a code was sent less than a minute ago or too many were sent this hour.
 */
export function startSignup(ctx: Ctx, s: { email: string; name: string; passwordHash: string; ip?: string }) {
  const now = Date.now();
  const prev = getPending(ctx, s.email);
  if (prev) {
    const wait = prev.last_sent_at + RESEND_COOLDOWN_MS - now;
    if (wait > 0) throw new HttpError(429, `Please wait ${Math.ceil(wait / 1000)} seconds before asking for a new code.`, 'code_cooldown');
    if (prev.sends_window_start > now - 3600_000 && prev.sends_in_window >= MAX_SENDS_PER_HOUR) {
      throw new HttpError(429, 'Too many codes were sent to this address. Please try again in an hour.', 'code_limit');
    }
  }
  const inWindow = prev && prev.sends_window_start > now - 3600_000;
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  ctx.db
    .prepare(
      `INSERT INTO pending_signups (email, name, password_hash, code_hash, attempts, code_expires_at, last_sent_at, sends_window_start, sends_in_window, created_at, ip)
       VALUES (@email, @name, @hash, @code, 0, @exp, @now, @ws, @wc, @created, @ip)
       ON CONFLICT(email) DO UPDATE SET name = @name, password_hash = @hash, code_hash = @code, attempts = 0, code_expires_at = @exp,
         last_sent_at = @now, sends_window_start = @ws, sends_in_window = @wc, ip = @ip`,
    )
    .run({
      email: s.email,
      name: s.name,
      hash: s.passwordHash,
      code: codeHash(ctx, s.email, code),
      exp: now + CODE_TTL_MS,
      now,
      ws: inWindow ? prev!.sends_window_start : now,
      wc: inWindow ? prev!.sends_in_window + 1 : 1,
      created: prev?.created_at ?? now,
      ip: s.ip ?? null,
    });
  ctx.mailer.send(
    simpleEmail({
      to: s.email,
      subject: 'Your ClassDeck verification code',
      lines: [`Hi ${s.name},`, 'Enter this code to finish creating your ClassDeck account. It works for 10 minutes.'],
      code,
      footer: 'If you didn’t try to create an account, you can ignore this email.',
    }),
  );
  return { codeExpiresAt: now + CODE_TTL_MS, resendAfter: now + RESEND_COOLDOWN_MS };
}

/** Checks a code. On success removes the pending row and returns it; otherwise counts the attempt and throws. */
export function checkCode(ctx: Ctx, email: string, code: string): PendingSignup {
  const p = getPending(ctx, email);
  if (!p) throw badRequest('This sign-up has expired. Please fill in the form again.', 'signup_expired');
  if (p.attempts >= MAX_ATTEMPTS) throw badRequest('Too many wrong codes. Ask for a new code.', 'code_locked');
  if (p.code_expires_at < Date.now()) throw badRequest('This code has expired. Ask for a new code.', 'code_expired');
  const expected = Buffer.from(p.code_hash, 'hex');
  const given = Buffer.from(codeHash(ctx, email, code), 'hex');
  if (!crypto.timingSafeEqual(expected, given)) {
    const attempts = p.attempts + 1;
    ctx.db.prepare('UPDATE pending_signups SET attempts = ? WHERE email = ?').run(attempts, email);
    const left = MAX_ATTEMPTS - attempts;
    throw badRequest(left > 0 ? `That code isn’t right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes. Ask for a new code.', left > 0 ? 'code_wrong' : 'code_locked');
  }
  ctx.db.prepare('DELETE FROM pending_signups WHERE email = ?').run(email);
  return p;
}

export const purgeOldPendingSignups = (ctx: Ctx) => ctx.db.prepare('DELETE FROM pending_signups WHERE created_at < ?').run(Date.now() - PENDING_TTL_MS);
