import crypto from 'node:crypto';

// Content URLs are capabilities: CONTENT_URL/v/<versionId>.<exp>.<sig>/<path>.
// The content origin never sees cookies, so this signature is its only access check.

const BUCKET_S = 6 * 3600;

const sign = (secret: string, versionId: string, exp: number) =>
  crypto.createHmac('sha256', secret).update(`${versionId}.${exp}`).digest('base64url').slice(0, 32);

/** Expiry is rounded up to a 6h bucket (6–12h lifetime) so the URL stays stable and cacheable. */
export function issueContentToken(secret: string, versionId: string, nowMs = Date.now()) {
  const now = Math.floor(nowMs / 1000);
  const exp = (Math.floor(now / BUCKET_S) + 2) * BUCKET_S;
  return `${versionId}.${exp}.${sign(secret, versionId, exp)}`;
}

export function verifyContentToken(secret: string, token: string, nowMs = Date.now()): string | null {
  const m = /^([0-9A-Z]{26})\.(\d{1,12})\.([A-Za-z0-9_-]{32})$/.exec(token);
  if (!m) return null;
  const [, versionId, expStr, sig] = m;
  const exp = Number(expStr);
  if (exp * 1000 < nowMs) return null;
  const expected = Buffer.from(sign(secret, versionId, exp));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  return versionId;
}
