import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, setup } from './helpers.js';
import { issueContentToken, verifyContentToken } from '../src/content/token.js';
import { injectBridge } from '../src/content/server.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => (t = await setup({ VERSION_KEEP: '3' })));
afterEach(async () => t.close());

const LESSON = '<!DOCTYPE html><html><head><title>My Quiz</title></head><body><h1>Hello</h1></body></html>';

async function twoTeachers() {
  const alice = new Client(t.app);
  await alice.register('alice@x.test');
  const bob = new Client(t.app);
  await bob.register('bob@x.test');
  return { alice, bob };
}

const contentPath = (url: string) => new URL(url).pathname;

describe('lessons CRUD', () => {
  it('creates from pasted HTML, taking the title from <title>', async () => {
    const { alice } = await twoTeachers();
    const { id } = (await alice.req('POST', '/api/lessons', { html: LESSON })).json();
    const list = (await alice.req('GET', '/api/lessons')).json().lessons;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, title: 'My Quiz' });
    expect((await alice.req('GET', `/api/lessons/${id}/source`)).json().html).toBe(LESSON);
  });

  it('updates metadata and content, creating versions and pruning beyond VERSION_KEEP', async () => {
    const { alice } = await twoTeachers();
    const { id } = (await alice.req('POST', '/api/lessons', { html: LESSON, title: 'T' })).json();
    for (let i = 0; i < 5; i++) await alice.req('PUT', `/api/lessons/${id}`, { html: `<p>v${i}</p>` });
    await alice.req('PUT', `/api/lessons/${id}`, { title: 'Renamed', html: '<p>v4</p>' }); // unchanged html → no new version
    const versions = t.ctx.db.prepare('SELECT n FROM lesson_versions WHERE lesson_id = ? ORDER BY n').pluck().all(id);
    expect(versions).toEqual([4, 5, 6]);
    const got = (await alice.req('GET', `/api/lessons/${id}`)).json();
    expect(got.lesson.title).toBe('Renamed');
  });

  it('uploads an .html file and rejects other types', async () => {
    const { alice } = await twoTeachers();
    const boundary = '----cd';
    const mp = (name: string, body: string) =>
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: text/html\r\n\r\n${body}\r\n--${boundary}--\r\n`;
    const send = (name: string) =>
      t.app.inject({
        method: 'POST',
        url: '/api/lessons/upload',
        payload: mp(name, LESSON),
        headers: { cookie: alice.cookie, origin: 'http://app.test', 'x-csrf-token': alice.csrf, 'content-type': `multipart/form-data; boundary=${boundary}` },
      });
    expect((await send('my-lesson.html')).statusCode).toBe(200);
    expect((await send('evil.php')).statusCode).toBe(400);
  });

  it('soft-deletes', async () => {
    const { alice } = await twoTeachers();
    const { id } = (await alice.req('POST', '/api/lessons', { html: LESSON })).json();
    expect((await alice.req('DELETE', `/api/lessons/${id}`)).statusCode).toBe(200);
    expect((await alice.req('GET', '/api/lessons')).json().lessons).toHaveLength(0);
    expect((await alice.req('GET', `/api/lessons/${id}`)).statusCode).toBe(404);
  });
});

describe('IDOR: one teacher can never touch another teacher\'s private lesson', () => {
  it('returns 404 for every endpoint', async () => {
    const { alice, bob } = await twoTeachers();
    const { id } = (await alice.req('POST', '/api/lessons', { html: LESSON })).json();
    for (const [m, u, b] of [
      ['GET', `/api/lessons/${id}`],
      ['GET', `/api/lessons/${id}/source`],
      ['GET', `/api/lessons/${id}/view`],
      ['PUT', `/api/lessons/${id}`, { title: 'pwned' }],
      ['DELETE', `/api/lessons/${id}`],
    ] as const) {
      expect((await bob.req(m, u, b)).statusCode, `${m} ${u}`).toBe(404);
    }
    expect((await bob.req('GET', '/api/lessons')).json().lessons).toHaveLength(0);
    expect((await alice.req('GET', `/api/lessons/${id}`)).json().lesson.title).toBe('My Quiz');
  });

  it('requires a session', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/lessons' });
    expect(res.statusCode).toBe(401);
  });
});

describe('content origin', () => {
  it('serves the lesson with the bridge injected, sandbox CSP and no cookies', async () => {
    const { alice } = await twoTeachers();
    const { id } = (await alice.req('POST', '/api/lessons', { html: LESSON })).json();
    const view = (await alice.req('GET', `/api/lessons/${id}/view`)).json();
    expect(view.contentUrl.startsWith('http://content.test/v/')).toBe(true);
    const res = await t.content.inject({ method: 'GET', url: contentPath(view.contentUrl) });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<head><script src="/_cd/bridge.js"></script><title>My Quiz</title>');
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain('sandbox allow-scripts');
    expect(csp).not.toContain('allow-same-origin');
    expect(csp).toContain('frame-ancestors http://app.test');
    expect(csp).toContain('https://cdn.jsdelivr.net');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('has no API routes', async () => {
    expect((await t.content.inject({ method: 'GET', url: '/api/lessons' })).statusCode).toBe(404);
    expect((await t.content.inject({ method: 'GET', url: '/api/auth/me' })).statusCode).toBe(404);
  });

  it('rejects tampered, expired and unknown tokens', async () => {
    const { alice } = await twoTeachers();
    const { id } = (await alice.req('POST', '/api/lessons', { html: LESSON })).json();
    const path = contentPath((await alice.req('GET', `/api/lessons/${id}/view`)).json().contentUrl);
    const [, , token] = path.split('/');
    const [vid, exp, sig] = token.split('.');
    const bad = [`${vid}.${Number(exp) + 1}.${sig}`, `${vid}.${exp}.${'A'.repeat(32)}`, `${vid}.${exp}`];
    for (const tok of bad) expect((await t.content.inject({ method: 'GET', url: `/v/${tok}/` })).statusCode).toBe(404);
    const secret = t.ctx.cfg.contentSecret;
    const old = issueContentToken(secret, vid, Date.now() - 13 * 3600_000);
    expect(verifyContentToken(secret, old)).toBeNull();
    expect(verifyContentToken(secret, issueContentToken(secret, vid))).toBe(vid);
  });

  it('stops serving content of locked users', async () => {
    const { alice } = await twoTeachers();
    const { id } = (await alice.req('POST', '/api/lessons', { html: LESSON })).json();
    const path = contentPath((await alice.req('GET', `/api/lessons/${id}/view`)).json().contentUrl);
    t.ctx.db.prepare("UPDATE users SET status = 'locked' WHERE email = 'alice@x.test'").run();
    expect((await t.content.inject({ method: 'GET', url: path })).statusCode).toBe(404);
  });

  it('serves only files listed in the manifest (no path traversal)', async () => {
    const { alice } = await twoTeachers();
    const { id } = (await alice.req('POST', '/api/lessons', { html: LESSON })).json();
    const path = contentPath((await alice.req('GET', `/api/lessons/${id}/view`)).json().contentUrl);
    for (const p of ['../../../etc/passwd', '%2e%2e/%2e%2e/classdeck.db', 'constructor', '__proto__']) {
      expect((await t.content.inject({ method: 'GET', url: path + p })).statusCode, p).not.toBe(200);
    }
  });
});

describe('injectBridge', () => {
  it('keeps the doctype first so pages stay in standards mode', () => {
    expect(injectBridge('<!DOCTYPE html><html><body>x</body></html>')).toBe('<!DOCTYPE html><html><script src="/_cd/bridge.js"></script><body>x</body></html>');
    expect(injectBridge('<p>bare</p>')).toBe('<script src="/_cd/bridge.js"></script><p>bare</p>');
    expect(injectBridge('<HEAD lang="en">')).toBe('<HEAD lang="en"><script src="/_cd/bridge.js"></script>');
  });
});
