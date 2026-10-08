import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, setup } from './helpers.js';
import { ftsQuery, purgeExpiredTrash } from '../src/lessons/library.js';
import { collectGarbage } from '../src/storage/gc.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => (t = await setup()));
afterEach(async () => t.close());

async function teacher() {
  const c = new Client(t.app);
  await c.register(`t${Math.random()}@x.test`);
  return c;
}

async function lesson(c: Client, title: string, meta: Record<string, unknown> = {}) {
  const { id } = (await c.req('POST', '/api/lessons', { html: `<h1>${title}</h1>`, title })).json();
  if (Object.keys(meta).length) {
    const res = await c.req('PUT', `/api/lessons/${id}`, meta);
    expect(res.statusCode, res.body).toBe(200);
  }
  return id as string;
}

const titles = async (c: Client, qs = '') => (await c.req('GET', `/api/lessons${qs}`)).json().lessons.map((l: { title: string }) => l.title);

describe('labels', () => {
  it('stores several levels, skills and tags; rejects unknown values', async () => {
    const c = await teacher();
    const id = await lesson(c, 'Animals', { levels: ['A2', 'Kids'], skills: ['Vocabulary', 'Game'], tags: ['animals', ' Animals ', 'zoo  trip'] });
    const l = (await c.req('GET', `/api/lessons/${id}`)).json().lesson;
    expect(l.levels).toEqual(['A2', 'Kids']);
    expect(l.skills).toEqual(['Game', 'Vocabulary']);
    expect(l.tags.sort()).toEqual(['animals', 'zoo trip']);
    for (const level of ['IELTS', 'Pre-IELTS', 'Young', 'iTalks']) {
      expect((await c.req('PUT', `/api/lessons/${id}`, { levels: [level] })).statusCode).toBe(200);
    }
    expect((await c.req('PUT', `/api/lessons/${id}`, { levels: ['Z9'] })).statusCode).toBe(400);
    expect((await c.req('PUT', `/api/lessons/${id}`, { skills: ['Hacking'] })).statusCode).toBe(400);
    expect((await c.req('PUT', `/api/lessons/${id}`, { tags: Array.from({ length: 25 }, (_, i) => `t${i}`) })).statusCode).toBe(400);
  });
});

describe('search, filters, sorting, paging', () => {
  it('full-text search on title, description and tags, by word prefix and ignoring accents', async () => {
    const c = await teacher();
    await lesson(c, 'Animal Flashcards', { tags: ['zoo'] });
    await lesson(c, 'Past Simple Quiz', { description: 'Irregular verbs practice' });
    await lesson(c, 'Bài học tiếng Việt');
    expect(await titles(c, '?q=anim')).toEqual(['Animal Flashcards']);
    expect(await titles(c, '?q=zoo')).toEqual(['Animal Flashcards']);
    expect(await titles(c, '?q=irregular%20verb')).toEqual(['Past Simple Quiz']);
    expect(await titles(c, '?q=tieng%20viet')).toEqual(['Bài học tiếng Việt']);
    expect(await titles(c, '?q=nothing-here')).toEqual([]);
    // FTS syntax characters are neutralised rather than causing errors.
    for (const q of ['"', 'a*', 'NEAR(', '(x OR', '^', '{']) expect((await c.req('GET', `/api/lessons?q=${encodeURIComponent(q)}`)).statusCode).toBe(200);
  });

  it('search index follows edits', async () => {
    const c = await teacher();
    const id = await lesson(c, 'Old name');
    await c.req('PUT', `/api/lessons/${id}`, { title: 'Weather words' });
    expect(await titles(c, '?q=weather')).toEqual(['Weather words']);
    expect(await titles(c, '?q=old')).toEqual([]);
  });

  it('filters by level, skill, tag and favourites, and sorts', async () => {
    const c = await teacher();
    const a = await lesson(c, 'B lesson', { levels: ['IELTS'], skills: ['Writing'], tags: ['essay'] });
    await lesson(c, 'A lesson', { levels: ['Kids'], skills: ['Phonics'] });
    await lesson(c, 'C lesson', { levels: ['IELTS', 'C1'], skills: ['Reading'] });
    expect((await titles(c, '?level=IELTS')).sort()).toEqual(['B lesson', 'C lesson']);
    expect(await titles(c, '?skill=Phonics')).toEqual(['A lesson']);
    expect(await titles(c, '?tag=ESSAY')).toEqual(['B lesson']);
    await c.req('PUT', `/api/lessons/${a}/favorite`, { favorite: true });
    expect(await titles(c, '?favorite=1')).toEqual(['B lesson']);
    expect(await titles(c, '?sort=title')).toEqual(['A lesson', 'B lesson', 'C lesson']);
    expect(await titles(c, '?level=Nope')).toEqual([]); // unknown level: nothing matches
  });

  it('pages results', async () => {
    const c = await teacher();
    for (let i = 0; i < 5; i++) await lesson(c, `L${i}`);
    const p1 = (await c.req('GET', '/api/lessons?sort=title&limit=2')).json();
    const p3 = (await c.req('GET', '/api/lessons?sort=title&limit=2&offset=4')).json();
    expect(p1.total).toBe(5);
    expect(p1.lessons.map((l: { title: string }) => l.title)).toEqual(['L0', 'L1']);
    expect(p3.lessons.map((l: { title: string }) => l.title)).toEqual(['L4']);
  });

  it('lists tags in use', async () => {
    const c = await teacher();
    await lesson(c, 'x', { tags: ['zoo', 'animals'] });
    await lesson(c, 'y', { tags: ['Zoo'] });
    const tags = (await c.req('GET', '/api/tags')).json().tags;
    expect(tags.map((t: { tag: string; count: number }) => [t.tag.toLowerCase(), t.count])).toEqual([
      ['animals', 1],
      ['zoo', 2],
    ]);
  });
});

describe('folders', () => {
  it('two levels deep; folder view includes subfolders; delete keeps lessons', async () => {
    const c = await teacher();
    const root = (await c.req('POST', '/api/folders', { name: 'Grade 6' })).json().id;
    const sub = (await c.req('POST', '/api/folders', { name: 'Unit 1', parentId: root })).json().id;
    expect((await c.req('POST', '/api/folders', { name: 'Too deep', parentId: sub })).statusCode).toBe(400);

    await lesson(c, 'In root', { folderId: root });
    await lesson(c, 'In sub', { folderId: sub });
    await lesson(c, 'Loose');
    expect((await titles(c, `?folder=${root}`)).sort()).toEqual(['In root', 'In sub']);
    expect(await titles(c, `?folder=${sub}`)).toEqual(['In sub']);
    expect(await titles(c, '?folder=none')).toEqual(['Loose']);
    const counts = Object.fromEntries((await c.req('GET', '/api/folders')).json().folders.map((f: { id: string; lessonCount: number }) => [f.id, f.lessonCount]));
    expect(counts).toEqual({ [root]: 2, [sub]: 1 }); // a folder counts its subfolders' lessons too

    await c.req('PATCH', `/api/folders/${sub}`, { name: 'Unit One' });
    const list = (await c.req('GET', '/api/folders')).json();
    expect(list.folders.map((f: { name: string }) => f.name).sort()).toEqual(['Grade 6', 'Unit One']);

    await c.req('DELETE', `/api/folders/${root}`);
    expect((await c.req('GET', '/api/folders')).json().folders).toEqual([]);
    expect((await titles(c, '?folder=none')).sort()).toEqual(['In root', 'In sub', 'Loose']);
  });

  it('a teacher cannot see, use or change another teacher\'s folders', async () => {
    const a = await teacher();
    const b = await teacher();
    const fa = (await a.req('POST', '/api/folders', { name: 'Private' })).json().id;
    const lb = await lesson(b, 'Mine');
    expect((await b.req('PUT', `/api/lessons/${lb}`, { folderId: fa })).statusCode).toBe(404);
    expect((await b.req('POST', '/api/lessons', { html: '<p>x</p>', folderId: fa })).statusCode).toBe(404);
    expect((await b.req('POST', '/api/folders', { name: 'x', parentId: fa })).statusCode).toBe(404);
    expect((await b.req('PATCH', `/api/folders/${fa}`, { name: 'pwned' })).statusCode).toBe(404);
    expect((await b.req('DELETE', `/api/folders/${fa}`)).statusCode).toBe(404);
    expect((await b.req('GET', `/api/lessons?folder=${fa}`)).statusCode).toBe(404);
    expect((await b.req('GET', '/api/folders')).json().folders).toEqual([]);
  });
});

describe('favorites and duplicate', () => {
  it('duplicates content, labels, folder and cover without copying files', async () => {
    const c = await teacher();
    const f = (await c.req('POST', '/api/folders', { name: 'F' })).json().id;
    const id = await lesson(c, 'Original', { levels: ['B1'], tags: ['x'], folderId: f });
    const blobsBefore = t.ctx.db.prepare('SELECT COUNT(*) FROM blobs').pluck().get();
    const copy = (await c.req('POST', `/api/lessons/${id}/duplicate`)).json().id;
    expect(t.ctx.db.prepare('SELECT COUNT(*) FROM blobs').pluck().get()).toBe(blobsBefore);
    const l = (await c.req('GET', `/api/lessons/${copy}`)).json().lesson;
    expect(l).toMatchObject({ title: 'Copy of Original', levels: ['B1'], tags: ['x'], folderId: f });
    expect((await c.req('GET', `/api/lessons/${copy}/source`)).json().html).toBe('<h1>Original</h1>');
    // Editing the copy leaves the original alone.
    await c.req('PUT', `/api/lessons/${copy}`, { html: '<h1>Changed</h1>' });
    expect((await c.req('GET', `/api/lessons/${id}/source`)).json().html).toBe('<h1>Original</h1>');
  });

  it('cannot favourite or duplicate someone else\'s lesson', async () => {
    const a = await teacher();
    const b = await teacher();
    const id = await lesson(a, 'Private');
    expect((await b.req('PUT', `/api/lessons/${id}/favorite`, { favorite: true })).statusCode).toBe(404);
    expect((await b.req('POST', `/api/lessons/${id}/duplicate`)).statusCode).toBe(404);
  });
});

describe('trash', () => {
  it('delete → trash → restore / delete forever / empty', async () => {
    const c = await teacher();
    const a = await lesson(c, 'A');
    const b = await lesson(c, 'B');
    const d = await lesson(c, 'D');
    for (const id of [a, b, d]) await c.req('DELETE', `/api/lessons/${id}`);
    expect(await titles(c)).toEqual([]);
    expect(await titles(c, '?q=A')).toEqual([]);
    const trash = (await c.req('GET', '/api/trash')).json();
    expect(trash.lessons).toHaveLength(3);
    expect(trash.lessons[0].purgeAt - trash.lessons[0].deletedAt).toBe(30 * 86400_000);

    await c.req('POST', `/api/trash/${a}/restore`);
    expect(await titles(c)).toEqual(['A']);
    await c.req('DELETE', `/api/trash/${b}`);
    expect((await c.req('GET', '/api/trash')).json().lessons).toHaveLength(1);
    await c.req('DELETE', '/api/trash');
    expect((await c.req('GET', '/api/trash')).json().lessons).toHaveLength(0);
    expect(t.ctx.db.prepare('SELECT COUNT(*) FROM lessons_fts WHERE lesson_id IN (?, ?)').pluck().get(b, d)).toBe(0);
  });

  it('trashed lessons are not accessible and not served', async () => {
    const c = await teacher();
    const id = await lesson(c, 'Gone');
    const url = new URL((await c.req('GET', `/api/lessons/${id}/view`)).json().contentUrl).pathname;
    await c.req('DELETE', `/api/lessons/${id}`);
    expect((await c.req('GET', `/api/lessons/${id}/view`)).statusCode).toBe(404);
    expect((await c.req('PUT', `/api/lessons/${id}`, { title: 'x' })).statusCode).toBe(404);
    expect((await t.content.inject({ method: 'GET', url })).statusCode).toBe(404); // already-issued links stop working too
  });

  it('auto-purges after 30 days and frees the files', async () => {
    const c = await teacher();
    const id = await lesson(c, 'Old');
    await c.req('DELETE', `/api/lessons/${id}`);
    expect(purgeExpiredTrash(t.ctx)).toBe(0);
    expect(purgeExpiredTrash(t.ctx, Date.now() + 31 * 86400_000)).toBe(1);
    t.ctx.db.prepare('UPDATE blobs SET created_at = 0').run();
    expect(collectGarbage(t.ctx).deleted).toBeGreaterThan(0);
  });

  it('another teacher cannot restore or purge my trash', async () => {
    const a = await teacher();
    const b = await teacher();
    const id = await lesson(a, 'Mine');
    await a.req('DELETE', `/api/lessons/${id}`);
    expect((await b.req('POST', `/api/trash/${id}/restore`)).statusCode).toBe(404);
    expect((await b.req('DELETE', `/api/trash/${id}`)).statusCode).toBe(404);
    await b.req('DELETE', '/api/trash');
    expect((await a.req('GET', '/api/trash')).json().lessons).toHaveLength(1);
  });
});

describe('ftsQuery', () => {
  it('quotes words and adds prefix matching', () => {
    expect(ftsQuery('  past  simple ')).toBe('"past"* "simple"*');
    expect(ftsQuery('"')).toBeNull();
  });
});
