import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP, Client, setup } from './helpers.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => (t = await setup({ EMAIL_VERIFICATION: 'true' })));
afterEach(async () => {
  vi.useRealTimers();
  await t.close();
});

let seq = 0;
const mail = () => `v${seq++}-${Math.random().toString(36).slice(2, 7)}@x.test`;
const PW = 'correct horse battery';

/** The first account is the admin and never needs a code. */
async function admin() {
  const c = new Client(t.app);
  const r = await c.req('POST', '/api/auth/register', { email: mail(), password: PW, name: 'Admin' });
  expect(r.json()).toEqual({ ok: true });
  await c.refreshCsrf();
  return c;
}
const lastCode = () => /\b(\d{6})\b/.exec(t.mailer.sent.at(-1)!.text)![1];
const post = (c: Client, url: string, body: unknown) => c.req('POST', url, body);

describe('email verification at sign-up', () => {
  it('first account needs no code; later sign-ups get a code and the account is created only after it', async () => {
    await admin();
    expect(t.mailer.sent).toHaveLength(0);
    const email = mail();
    const c = new Client(t.app);
    const r = await post(c, '/api/auth/register', { email, password: PW, name: 'Teacher' });
    expect(r.json()).toMatchObject({ verify: true, email });
    expect(c.cookie).toBe(''); // not signed in yet
    expect(t.ctx.db.prepare('SELECT COUNT(*) FROM users WHERE email = ?').pluck().get(email)).toBe(0);

    const m = t.mailer.sent.at(-1)!;
    expect(m).toMatchObject({ to: email, subject: 'Your ClassDeck verification code' });
    expect(m.html).toMatch(/\d{6}/);
    const code = lastCode();
    // The code itself is never stored.
    expect(JSON.stringify(t.ctx.db.prepare('SELECT * FROM pending_signups').all())).not.toContain(code);

    const ok = await post(c, '/api/auth/register/verify', { email, code });
    expect(ok.statusCode, ok.body).toBe(200);
    await c.refreshCsrf();
    const me = (await c.req('GET', '/api/auth/me')).json().user;
    expect(me).toMatchObject({ email, name: 'Teacher', role: 'teacher' });
    expect(t.ctx.db.prepare('SELECT email_verified_at FROM users WHERE email = ?').pluck().get(email)).toBeTypeOf('number');
    // The password chosen in the form works.
    expect((await new Client(t.app).login(email, PW)).statusCode).toBe(200);
    // A code can't be used twice.
    expect((await post(new Client(t.app), '/api/auth/register/verify', { email, code })).statusCode).toBe(400);
  });

  it('locks the code after 5 wrong tries', async () => {
    await admin();
    const email = mail();
    const c = new Client(t.app);
    await post(c, '/api/auth/register', { email, password: PW, name: 'T' });
    const code = lastCode();
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 4; i >= 1; i--) {
      const r = await post(c, '/api/auth/register/verify', { email, code: wrong });
      expect(r.json().error).toContain(`${i} ${i === 1 ? 'try' : 'tries'} left`);
    }
    expect((await post(c, '/api/auth/register/verify', { email, code: wrong })).json().code).toBe('code_locked');
    // Even the right code no longer works…
    expect((await post(c, '/api/auth/register/verify', { email, code })).json().code).toBe('code_locked');
  });

  it('codes expire after 10 minutes; resend waits a minute, gives a new code and resets tries', async () => {
    await admin();
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const email = mail();
    const c = new Client(t.app);
    await post(c, '/api/auth/register', { email, password: PW, name: 'T' });
    const first = lastCode();
    expect((await post(c, '/api/auth/register/resend', { email })).statusCode).toBe(429); // too soon
    vi.setSystemTime(Date.now() + 11 * 60_000);
    expect((await post(c, '/api/auth/register/verify', { email, code: first })).json().code).toBe('code_expired');
    expect((await post(c, '/api/auth/register/resend', { email })).statusCode).toBe(200);
    expect(t.mailer.sent).toHaveLength(2);
    const second = lastCode();
    if (second !== first) expect((await post(c, '/api/auth/register/verify', { email, code: first })).json().code).toBe('code_wrong');
    expect((await post(c, '/api/auth/register/verify', { email, code: second })).statusCode).toBe(200);
  });

  it('limits codes to 5 per hour per address', async () => {
    await admin();
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const email = mail();
    const c = new Client(t.app);
    await post(c, '/api/auth/register', { email, password: PW, name: 'T' });
    for (let i = 0; i < 4; i++) {
      vi.setSystemTime(Date.now() + 61_000);
      expect((await post(c, '/api/auth/register/resend', { email })).statusCode).toBe(200);
    }
    vi.setSystemTime(Date.now() + 61_000);
    expect((await post(c, '/api/auth/register/resend', { email })).json().code).toBe('code_limit');
    vi.setSystemTime(Date.now() + 3600_000);
    expect((await post(c, '/api/auth/register/resend', { email })).statusCode).toBe(200);
  });

  it('registering again with the same email replaces the pending sign-up (new name/password, cooldown kept)', async () => {
    await admin();
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const email = mail();
    await post(new Client(t.app), '/api/auth/register', { email, password: PW, name: 'Old' });
    expect((await post(new Client(t.app), '/api/auth/register', { email, password: 'another password', name: 'New' })).statusCode).toBe(429);
    vi.setSystemTime(Date.now() + 61_000);
    await post(new Client(t.app), '/api/auth/register', { email, password: 'another password', name: 'New' });
    const c = new Client(t.app);
    await post(c, '/api/auth/register/verify', { email, code: lastCode() });
    await c.refreshCsrf();
    expect((await c.req('GET', '/api/auth/me')).json().user.name).toBe('New');
    expect((await new Client(t.app).login(email, 'another password')).statusCode).toBe(200);
  });

  it('existing emails are refused as before; closed sign-up blocks codes and verification', async () => {
    const a = await admin();
    const email = mail();
    await post(new Client(t.app), '/api/auth/register', { email, password: PW, name: 'T' });
    const code = lastCode();
    await a.req('PUT', '/api/admin/settings', { registrationMode: 'closed' });
    expect((await post(new Client(t.app), '/api/auth/register/verify', { email, code })).statusCode).toBe(403);
    await a.req('PUT', '/api/admin/settings', { registrationMode: 'open' });
    const adminEmail = (await a.req('GET', '/api/auth/me')).json().user.email;
    expect((await post(new Client(t.app), '/api/auth/register', { email: adminEmail, password: PW, name: 'X' })).json().code).toBe('email_taken');
  });

  it('can be turned off by the administrator, and is off when email is not configured', async () => {
    const a = await admin();
    await a.req('PUT', '/api/admin/settings', { emailVerification: false });
    expect((await new Client(t.app).req('GET', '/api/auth/status')).json().emailVerification).toBe(false);
    expect((await post(new Client(t.app), '/api/auth/register', { email: mail(), password: PW, name: 'T' })).json()).toEqual({ ok: true });
    await a.req('PUT', '/api/admin/settings', { emailVerification: true });
    expect((await new Client(t.app).req('GET', '/api/auth/status')).json().emailVerification).toBe(true);
    t.mailer.enabled = false; // as if SMTP were not set up
    expect((await post(new Client(t.app), '/api/auth/register', { email: mail(), password: PW, name: 'T' })).json()).toEqual({ ok: true });
  });

  it('a password link sent by an administrator also confirms the address', async () => {
    const a = await admin();
    const email = mail();
    const { setPasswordUrl } = (await a.req('POST', '/api/admin/users', { email, name: 'Added', sendEmail: false })).json();
    expect(t.ctx.db.prepare('SELECT email_verified_at FROM users WHERE email = ?').pluck().get(email)).toBeNull();
    await post(new Client(t.app), '/api/auth/reset', { token: setPasswordUrl.split('/').pop(), password: 'new password 1' });
    expect(t.ctx.db.prepare('SELECT email_verified_at FROM users WHERE email = ?').pluck().get(email)).toBeTypeOf('number');
    void APP;
  });
});

describe('test-only mail capture', () => {
  it('is ignored in production', async () => {
    const { loadConfig } = await import('../src/config.js');
    const base = { APP_URL: 'https://a.test', CONTENT_URL: 'https://c.test', SESSION_SECRET: 'x'.repeat(40), CONTENT_SIGNING_SECRET: 'y'.repeat(40), MAIL_CAPTURE_FILE: '/tmp/x' };
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).mailCaptureFile).toBeUndefined();
    expect(loadConfig({ ...base, NODE_ENV: 'development' }).mailCaptureFile).toBe('/tmp/x');
  });
});
