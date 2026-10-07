import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APP, Client, setup } from './helpers.js';
import { setSetting } from '../src/db/index.js';


let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => (t = await setup()));
afterEach(async () => t.close());

describe('auth', () => {
  it('makes the first account an admin and later ones teachers', async () => {
    const a = new Client(t.app);
    expect((await a.register('admin@school.test')).statusCode).toBe(200);
    expect((await a.req('GET', '/api/auth/me')).json().user.role).toBe('admin');
    const b = new Client(t.app);
    await b.register('teacher@school.test');
    expect((await b.req('GET', '/api/auth/me')).json().user.role).toBe('teacher');
  });

  it('stores an argon2id hash, never the password', async () => {
    await new Client(t.app).register('a@x.test', 'my secret pass');
    const hash = t.ctx.db.prepare('SELECT password_hash FROM users').pluck().get() as string;
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).not.toContain('my secret pass');
  });

  it('sets an httpOnly SameSite=Lax session cookie without a Domain attribute', async () => {
    const res = await new Client(t.app).req('POST', '/api/auth/register', { email: 'a@x.test', password: 'password123', name: 'A' });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it('rejects a wrong password and a duplicate email', async () => {
    const a = new Client(t.app);
    await a.register('a@x.test');
    expect((await new Client(t.app).login('a@x.test', 'wrong password')).statusCode).toBe(401);
    expect((await new Client(t.app).register('A@X.test')).statusCode).toBe(400);
  });

  it('locks an account out after 5 failed logins', async () => {
    await new Client(t.app).register('a@x.test');
    for (let i = 0; i < 5; i++) await new Client(t.app).login('a@x.test', 'nope nope');
    const res = await new Client(t.app).login('a@x.test');
    expect(res.statusCode).toBe(429);
  });

  it('honours closed registration after the first user', async () => {
    await new Client(t.app).register('admin@x.test');
    setSetting(t.ctx.db, 'registration_mode', 'invite');
    expect((await new Client(t.app).register('b@x.test')).statusCode).toBe(403);
  });

  it('blocks locked users, including existing sessions', async () => {
    const a = new Client(t.app);
    await a.register('admin@x.test');
    const b = new Client(t.app);
    await b.register('b@x.test');
    t.ctx.db.prepare("UPDATE users SET status = 'locked' WHERE email = 'b@x.test'").run();
    expect((await b.req('GET', '/api/lessons')).statusCode).toBe(401);
    expect((await new Client(t.app).login('b@x.test')).statusCode).toBe(403);
  });

  it('logout invalidates the session server-side', async () => {
    const a = new Client(t.app);
    await a.register('a@x.test');
    const cookie = a.cookie;
    await a.req('POST', '/api/auth/logout');
    const res = await t.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(res.statusCode).toBe(401);
  });
});

describe('CSRF and origin checks', () => {
  it('rejects state-changing requests from another origin (including the content subdomain)', async () => {
    const a = new Client(t.app);
    await a.register('a@x.test');
    for (const origin of ['http://evil.test', 'http://content.test']) {
      const res = await a.req('POST', '/api/lessons', { html: '<p>x</p>' }, { origin });
      expect(res.statusCode).toBe(403);
    }
  });

  it('rejects requests without the CSRF token', async () => {
    const a = new Client(t.app);
    await a.register('a@x.test');
    a.csrf = '';
    expect((await a.req('POST', '/api/lessons', { html: '<p>x</p>' })).statusCode).toBe(403);
    a.csrf = 'forged';
    expect((await a.req('POST', '/api/lessons', { html: '<p>x</p>' })).statusCode).toBe(403);
  });

  it('accepts same-origin requests with the right token', async () => {
    const a = new Client(t.app);
    await a.register('a@x.test');
    expect((await a.req('POST', '/api/lessons', { html: '<p>x</p>' })).statusCode).toBe(200);
  });

  it('rejects unsafe requests with no Origin/Sec-Fetch-Site at all', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'a@x.test', password: 'x' } });
    expect(res.statusCode).toBe(403);
  });
});

describe('security headers', () => {
  it('sends a strict CSP on the app that only frames the content origin', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/healthz', headers: { origin: APP } });
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain('frame-src http://content.test');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
