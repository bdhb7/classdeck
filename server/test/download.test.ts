import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import yauzl from 'yauzl';
import { Client, setup } from './helpers.js';
import { makeZip } from './zipwriter.js';
import { downloadName } from '../src/lessons/routes.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => (t = await setup()));
afterEach(async () => t.close());

async function teacher() {
  const c = new Client(t.app);
  const email = `t${Math.random().toString(36).slice(2)}@x.test`;
  await c.register(email);
  return Object.assign(c, { email });
}

/** Unpacks a zip into {path: content}. */
function unzip(buf: Buffer): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buf, { lazyEntries: true }, (err, zip) => {
      if (err) return reject(err);
      const out: Record<string, string> = {};
      zip.on('entry', (e: yauzl.Entry) =>
        zip.openReadStream(e, (err2, s) => {
          if (err2) return reject(err2);
          const chunks: Buffer[] = [];
          s.on('data', (c: Buffer) => chunks.push(c));
          s.on('end', () => ((out[e.fileName] = Buffer.concat(chunks).toString()), zip.readEntry()));
        }),
      );
      zip.on('end', () => resolve(out));
      zip.readEntry();
    });
  });
}

describe('lesson download', () => {
  it('returns the current files with their folders as a zip', async () => {
    const c = await teacher();
    const zip = makeZip([
      { name: 'index.html', data: '<title>Zoo</title><img src="img/a.svg">', deflate: true },
      { name: 'css/style.css', data: 'body{color:red}' },
      { name: 'img/a.svg', data: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
    ]);
    const { id } = (await c.upload('/api/lessons/upload', 'zoo.zip', zip)).json();
    await c.req('PUT', `/api/lessons/${id}`, { title: 'Unit 3: Animals “zoo” / review' });

    const res = await c.req('GET', `/api/lessons/${id}/download`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="Unit 3 Animals _zoo_ review.zip"; filename*=UTF-8''${encodeURIComponent('Unit 3 Animals “zoo” review.zip')}`,
    );
    expect(await unzip(res.rawPayload)).toEqual({
      'css/style.css': 'body{color:red}',
      'img/a.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
      'index.html': '<title>Zoo</title><img src="img/a.svg">',
    });
  });

  it('a downloaded zip uploads back as the same lesson', async () => {
    const c = await teacher();
    const { id } = (await c.req('POST', '/api/lessons', { title: 'Pasted', html: '<h1>Hi</h1>' })).json();
    const files = await unzip((await c.req('GET', `/api/lessons/${id}/download`)).rawPayload);
    expect(Object.keys(files)).toEqual(['index.html']);
    const again = await c.upload('/api/lessons/upload', 'x.zip', (await c.req('GET', `/api/lessons/${id}/download`)).rawPayload);
    expect(again.statusCode, again.body).toBe(200);
  });

  it('needs edit access, like the code editor', async () => {
    const owner = await teacher();
    const viewer = await teacher();
    const editor = await teacher();
    const stranger = await teacher();
    const { id } = (await owner.req('POST', '/api/lessons', { title: 'L', html: '<h1>x</h1>' })).json();
    await owner.req('POST', `/api/lessons/${id}/shares`, { email: viewer.email, permission: 'view' });
    await owner.req('POST', `/api/lessons/${id}/shares`, { email: editor.email, permission: 'edit' });
    expect((await editor.req('GET', `/api/lessons/${id}/download`)).statusCode).toBe(200);
    expect([403, 404]).toContain((await viewer.req('GET', `/api/lessons/${id}/download`)).statusCode);
    expect((await stranger.req('GET', `/api/lessons/${id}/download`)).statusCode).toBe(404);
    expect((await new Client(t.app).req('GET', `/api/lessons/${id}/download`)).statusCode).toBe(401);
  });

  it('builds a safe file name from the title', () => {
    expect(downloadName('  ../..  ')).toBe('lesson.zip');
    expect(downloadName('a\u0000b\nc')).toBe('a b c.zip');
    expect(downloadName('Bài 1: Gia đình')).toBe('Bài 1 Gia đình.zip');
  });
});
