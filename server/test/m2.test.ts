import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, setup } from './helpers.js';
import { makeZip } from './zipwriter.js';
import { collectGarbage } from '../src/storage/gc.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => (t = await setup({ VERSION_KEEP: '3', DEFAULT_QUOTA_MB: '1', MAX_UPLOAD_MB: '5' })));
afterEach(async () => t.close());

const INDEX = '<!DOCTYPE html><html><head><title>Zip Lesson</title><link rel="stylesheet" href="css/style.css"></head><body><img src="img/cat.png"></body></html>';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a3e3a0a50000000049454e44ae426082', 'hex');

async function teacher() {
  const c = new Client(t.app);
  await c.register(`t${Math.random()}@x.test`);
  return c;
}

const contentPath = (url: string) => new URL(url).pathname;

describe('zip upload', () => {
  it('stores a multi-file lesson, strips a single top folder, skips junk and disallowed files', async () => {
    const c = await teacher();
    const zip = makeZip([
      { name: 'my-lesson/index.html', data: INDEX, deflate: true },
      { name: 'my-lesson/css/style.css', data: 'body{color:red}', deflate: true },
      { name: 'my-lesson/img/cat.png', data: PNG },
      { name: 'my-lesson/run.php', data: '<?php system($_GET[1]);' },
      { name: '__MACOSX/my-lesson/._index.html', data: 'junk' },
    ]);
    const res = await c.upload('/api/lessons/upload', 'lesson.zip', zip);
    expect(res.statusCode, res.body).toBe(200);
    const { id, skipped } = res.json();
    expect(skipped).toEqual(['my-lesson/run.php']);

    const view = (await c.req('GET', `/api/lessons/${id}/view`)).json();
    const base = contentPath(view.contentUrl);
    const html = await t.content.inject({ method: 'GET', url: base });
    expect(html.body).toContain('Zip Lesson');
    const css = await t.content.inject({ method: 'GET', url: base + 'css/style.css' });
    expect(css.statusCode).toBe(200);
    expect(css.headers['content-type']).toContain('text/css');
    const img = await t.content.inject({ method: 'GET', url: base + 'img/cat.png' });
    expect(img.headers['content-type']).toBe('image/png');
    expect((await t.content.inject({ method: 'GET', url: base + 'run.php' })).statusCode).toBe(404);
    expect((await c.req('GET', `/api/lessons/${id}`)).json().lesson.title).toBe('Zip Lesson');
  });

  it('uses the only root .html file when there is no index.html', async () => {
    const c = await teacher();
    const res = await c.upload('/api/lessons/upload', 'x.zip', makeZip([{ name: 'game.html', data: '<title>G</title>' }, { name: 'a.js', data: '1' }]));
    expect(res.statusCode).toBe(200);
  });

  const rejects: [string, () => Buffer][] = [
    ['zip-slip with ..', () => makeZip([{ name: 'index.html', data: 'x' }, { name: '../../evil.html', data: 'x' }])],
    ['absolute path', () => makeZip([{ name: '/etc/cron.d/x.html', data: 'x' }])],
    ['backslash traversal', () => makeZip([{ name: 'index.html', data: 'x' }, { name: '..\\..\\evil.js', data: 'x' }])],
    ['symlink', () => makeZip([{ name: 'index.html', data: 'x' }, { name: 'link.js', data: '/etc/passwd', mode: 0o120777 }])],
    ['zip bomb (huge ratio)', () => makeZip([{ name: 'index.html', data: Buffer.alloc(4 * 1024 * 1024), deflate: true }])],
    ['lying size header', () => makeZip([{ name: 'index.html', data: Buffer.alloc(3 * 1024 * 1024, 65), deflate: true, declaredSize: 100 }])],
    ['no index.html', () => makeZip([{ name: 'a.css', data: 'x' }, { name: 'b.css', data: 'y' }])],
    ['not a zip', () => Buffer.from('definitely not a zip file')],
  ];
  for (const [label, build] of rejects) {
    it(`rejects: ${label}`, async () => {
      const c = await teacher();
      const res = await c.upload('/api/lessons/upload', 'bad.zip', build());
      expect(res.statusCode, res.body).toBe(400);
      expect((await c.req('GET', '/api/lessons')).json().lessons).toHaveLength(0);
    });
  }

  it('rejects other file types', async () => {
    const c = await teacher();
    expect((await c.upload('/api/lessons/upload', 'x.exe', 'MZ')).statusCode).toBe(400);
  });

  it('enforces the storage quota', async () => {
    const c = await teacher(); // quota is 1 MB in this suite
    const big = makeZip([{ name: 'index.html', data: 'x' }, { name: 'a.mp3', data: Buffer.alloc(1100 * 1024, 1) }]);
    const res = await c.upload('/api/lessons/upload', 'big.zip', big);
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe('quota_exceeded');
    const s = (await c.req('GET', '/api/storage')).json();
    expect(s.quota).toBe(1024 * 1024);
  });

  it('replaces a lesson with a new upload and keeps editing the entry html of multi-file lessons', async () => {
    const c = await teacher();
    const { id } = (await c.req('POST', '/api/lessons', { html: '<p>v1</p>' })).json();
    const zip = makeZip([{ name: 'index.html', data: INDEX }, { name: 'img/cat.png', data: PNG }]);
    expect((await c.upload(`/api/lessons/${id}/upload`, 'v2.zip', zip)).statusCode).toBe(200);
    const src = (await c.req('GET', `/api/lessons/${id}/source`)).json();
    expect(src.html).toBe(INDEX);
    expect(src.assetBaseUrl).toMatch(/^http:\/\/content\.test\/v\//);
    expect(src.files).toEqual(['img/cat.png', 'index.html']);
    await c.req('PUT', `/api/lessons/${id}`, { html: INDEX.replace('Zip Lesson', 'Edited') });
    const view = (await c.req('GET', `/api/lessons/${id}/view`)).json();
    const img = await t.content.inject({ method: 'GET', url: contentPath(view.contentUrl) + 'img/cat.png' });
    expect(img.statusCode).toBe(200); // asset survived the html edit
  });
});

describe('versions', () => {
  it('lists, previews and restores versions; restore is itself a new version', async () => {
    const c = await teacher();
    const { id } = (await c.req('POST', '/api/lessons', { html: '<p>one</p>' })).json();
    await c.req('PUT', `/api/lessons/${id}`, { html: '<p>two</p>' });
    let list = (await c.req('GET', `/api/lessons/${id}/versions`)).json().versions;
    expect(list.map((v: { n: number }) => v.n)).toEqual([2, 1]);
    expect(list[0].isCurrent).toBe(true);

    const old = list[1];
    const prev = (await c.req('GET', `/api/lessons/${id}/versions/${old.id}/view`)).json();
    expect((await t.content.inject({ method: 'GET', url: contentPath(prev.contentUrl) })).body).toContain('one');

    expect((await c.req('POST', `/api/lessons/${id}/versions/${old.id}/restore`)).statusCode).toBe(200);
    expect((await c.req('GET', `/api/lessons/${id}/source`)).json().html).toBe('<p>one</p>');
    list = (await c.req('GET', `/api/lessons/${id}/versions`)).json().versions;
    expect(list.map((v: { n: number }) => v.n)).toEqual([3, 2, 1]);
  });

  it('cannot touch versions of someone else\'s lesson', async () => {
    const a = await teacher();
    const b = await teacher();
    const { id } = (await a.req('POST', '/api/lessons', { html: '<p>one</p>' })).json();
    const vid = (await a.req('GET', `/api/lessons/${id}/versions`)).json().versions[0].id;
    expect((await b.req('GET', `/api/lessons/${id}/versions`)).statusCode).toBe(404);
    expect((await b.req('GET', `/api/lessons/${id}/versions/${vid}/view`)).statusCode).toBe(404);
    expect((await b.req('POST', `/api/lessons/${id}/versions/${vid}/restore`)).statusCode).toBe(404);
    // A version id from another lesson can't be smuggled in either.
    const { id: bid } = (await b.req('POST', '/api/lessons', { html: '<p>b</p>' })).json();
    expect((await b.req('POST', `/api/lessons/${bid}/versions/${vid}/restore`)).statusCode).toBe(404);
  });

  it('garbage-collects files of pruned versions', async () => {
    const c = await teacher();
    const { id } = (await c.req('POST', '/api/lessons', { html: '<p>v0</p>' })).json();
    for (let i = 1; i <= 4; i++) await c.req('PUT', `/api/lessons/${id}`, { html: `<p>v${i}</p>` });
    t.ctx.db.prepare('UPDATE blobs SET created_at = 0').run(); // pretend everything is old
    const gc = collectGarbage(t.ctx);
    expect(gc.deleted).toBe(2); // v0 and v1 were pruned (keep = 3)
    expect((await c.req('GET', `/api/lessons/${id}/source`)).json().html).toBe('<p>v4</p>');
  });
});

describe('covers', () => {
  it('accepts an uploaded image, serves it, and refuses non-images', async () => {
    const c = await teacher();
    const { id } = (await c.req('POST', '/api/lessons', { html: '<p>x</p>' })).json();
    expect((await c.upload(`/api/lessons/${id}/cover`, 'c.png', PNG)).statusCode).toBe(200);
    const l = (await c.req('GET', `/api/lessons/${id}`)).json();
    expect(l.coverCustom).toBe(true);
    const img = await c.req('GET', l.lesson.coverUrl);
    expect(img.headers['content-type']).toBe('image/png');
    expect(String(img.headers['content-security-policy'])).toContain('sandbox');
    for (const bad of ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', '<html>not an image</html>']) {
      expect((await c.upload(`/api/lessons/${id}/cover`, 'c.png', bad)).statusCode).toBe(400);
    }
  });

  it('stores automatic thumbnails only while no custom cover is set', async () => {
    const c = await teacher();
    const { id } = (await c.req('POST', '/api/lessons', { html: '<p>x</p>' })).json();
    const info = (await c.req('GET', `/api/lessons/${id}`)).json();
    expect(info.coverNeedsCapture).toBe(true);
    const dataUrl = `data:image/png;base64,${PNG.toString('base64')}`;
    await c.req('POST', `/api/lessons/${id}/cover/auto`, { versionId: info.currentVersionId, dataUrl });
    expect((await c.req('GET', `/api/lessons/${id}`)).json().coverNeedsCapture).toBe(false);
    expect((await c.req('POST', `/api/lessons/${id}/cover/auto`, { versionId: info.currentVersionId, dataUrl: 'data:image/png;base64,PHN2Zz4=' })).statusCode).toBe(400);

    await c.upload(`/api/lessons/${id}/cover`, 'c.png', PNG);
    const r = (await c.req('POST', `/api/lessons/${id}/cover/auto`, { versionId: info.currentVersionId, dataUrl })).json();
    expect(r.ignored).toBe(true);
  });
});

describe('drafts', () => {
  it('saves, reads and clears drafts; saving the lesson clears its draft', async () => {
    const c = await teacher();
    await c.req('PUT', '/api/drafts/new', { title: 'T', html: '<p>draft</p>' });
    expect((await c.req('GET', '/api/drafts/new')).json().draft.html).toBe('<p>draft</p>');
    await c.req('POST', '/api/lessons', { html: '<p>draft</p>' });
    expect((await c.req('GET', '/api/drafts/new')).json().draft).toBeNull();

    const { id } = (await c.req('POST', '/api/lessons', { html: '<p>a</p>' })).json();
    await c.req('PUT', `/api/drafts/${id}`, { html: '<p>b</p>' });
    expect((await c.req('GET', `/api/drafts/${id}`)).json().draft.html).toBe('<p>b</p>');
    await c.req('PUT', `/api/lessons/${id}`, { html: '<p>b</p>' });
    expect((await c.req('GET', `/api/drafts/${id}`)).json().draft).toBeNull();
  });

  it('drafts are private', async () => {
    const a = await teacher();
    const b = await teacher();
    await a.req('PUT', '/api/drafts/new', { html: '<p>secret</p>' });
    expect((await b.req('GET', '/api/drafts/new')).json().draft).toBeNull();
    const { id } = (await a.req('POST', '/api/lessons', { html: '<p>a</p>' })).json();
    expect((await b.req('PUT', `/api/drafts/${id}`, { html: 'x' })).statusCode).toBe(404);
    expect((await b.req('GET', `/api/drafts/${id}`)).statusCode).toBe(404);
  });
});
