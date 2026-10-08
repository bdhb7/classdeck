import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, setup } from './helpers.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => (t = await setup()));
afterEach(async () => t.close());

async function teacher() {
  const c = new Client(t.app);
  await c.register(`t${Math.random()}@x.test`);
  return c;
}
const lesson = async (c: Client, title: string) => (await c.req('POST', '/api/lessons', { html: `<h1>${title}</h1>`, title })).json().id as string;
const plan = async (c: Client, id: string) => (await c.req('GET', `/api/playlists/${id}`)).json();
const itemTitles = async (c: Client, id: string) => (await plan(c, id)).items.map((i: { lesson: { title: string } | null }) => i.lesson?.title ?? null);

describe('lesson plans', () => {
  it('create with lessons, add more, notes, reorder, remove', async () => {
    const c = await teacher();
    const [a, b, d] = [await lesson(c, 'Warm-up'), await lesson(c, 'Vocabulary'), await lesson(c, 'Exit quiz')];
    const { id } = (await c.req('POST', '/api/playlists', { title: 'Monday 6A', lessonIds: [a, b] })).json();
    await c.req('POST', `/api/playlists/${id}/items`, { lessonIds: [d, a] }); // the same lesson may appear twice
    expect(await itemTitles(c, id)).toEqual(['Warm-up', 'Vocabulary', 'Exit quiz', 'Warm-up']);

    const items = (await plan(c, id)).items as { id: string }[];
    await c.req('PATCH', `/api/playlists/${id}/items/${items[1].id}`, { note: 'Ask about pets first' });
    await c.req('PUT', `/api/playlists/${id}/order`, { itemIds: [items[2].id, items[1].id, items[0].id, items[3].id] });
    expect(await itemTitles(c, id)).toEqual(['Exit quiz', 'Vocabulary', 'Warm-up', 'Warm-up']);
    expect((await plan(c, id)).items[1].note).toBe('Ask about pets first');

    await c.req('DELETE', `/api/playlists/${id}/items/${items[3].id}`);
    expect(await itemTitles(c, id)).toEqual(['Exit quiz', 'Vocabulary', 'Warm-up']);

    const list = (await c.req('GET', '/api/playlists')).json().playlists;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: 'Monday 6A', itemCount: 3 });
  });

  it('rejects an order that is not exactly the current items', async () => {
    const c = await teacher();
    const a = await lesson(c, 'A');
    const { id } = (await c.req('POST', '/api/playlists', { title: 'P', lessonIds: [a, a] })).json();
    const [x, y] = (await plan(c, id)).items.map((i: { id: string }) => i.id);
    for (const itemIds of [[x], [x, x], [x, y, y], [x, '01ARZ3NDEKTSV4RRFFQ69G5FAV']]) {
      expect((await c.req('PUT', `/api/playlists/${id}/order`, { itemIds })).statusCode).toBe(400);
    }
  });

  it('presents only playable lessons, with signed URLs and notes', async () => {
    const c = await teacher();
    const [a, b] = [await lesson(c, 'A'), await lesson(c, 'B')];
    const { id } = (await c.req('POST', '/api/playlists', { title: 'P', lessonIds: [a, b] })).json();
    const items = (await plan(c, id)).items;
    await c.req('PATCH', `/api/playlists/${id}/items/${items[0].id}`, { note: 'Start here' });
    await c.req('DELETE', `/api/lessons/${b}`); // to the trash

    const p = await plan(c, id);
    expect(p.items.map((i: { status: string }) => i.status)).toEqual(['ok', 'trashed']);
    const present = (await c.req('GET', `/api/playlists/${id}/present`)).json();
    expect(present.items).toHaveLength(1);
    expect(present.items[0]).toMatchObject({ lessonId: a, note: 'Start here', title: 'A' });
    const res = await t.content.inject({ method: 'GET', url: new URL(present.items[0].contentUrl).pathname });
    expect(res.body).toContain('<h1>A</h1>');

    // Purging the lesson removes it from the plan.
    await c.req('DELETE', `/api/trash/${b}`);
    expect((await plan(c, id)).items).toHaveLength(1);
  });

  it('cannot add a trashed lesson or exceed the item limit', async () => {
    const c = await teacher();
    const a = await lesson(c, 'A');
    const { id } = (await c.req('POST', '/api/playlists', { title: 'P' })).json();
    await c.req('DELETE', `/api/lessons/${a}`);
    expect((await c.req('POST', `/api/playlists/${id}/items`, { lessonIds: [a] })).statusCode).toBe(404);
    const b = await lesson(c, 'B');
    expect((await c.req('POST', `/api/playlists/${id}/items`, { lessonIds: Array(101).fill(b) })).statusCode).toBe(400);
  });

  it('duplicates a plan with its notes', async () => {
    const c = await teacher();
    const a = await lesson(c, 'A');
    const { id } = (await c.req('POST', '/api/playlists', { title: 'P', lessonIds: [a] })).json();
    await c.req('PATCH', `/api/playlists/${id}/items/${(await plan(c, id)).items[0].id}`, { note: 'n' });
    const copy = (await c.req('POST', `/api/playlists/${id}/duplicate`)).json().id;
    const p = await plan(c, copy);
    expect(p.playlist.title).toBe('Copy of P');
    expect(p.items[0]).toMatchObject({ lessonId: a, note: 'n' });
  });
});

describe('lesson plan access control', () => {
  it('another teacher cannot see or change my plan, nor add my lessons to theirs', async () => {
    const a = await teacher();
    const b = await teacher();
    const la = await lesson(a, 'Private lesson');
    const { id } = (await a.req('POST', '/api/playlists', { title: 'Mine', lessonIds: [la] })).json();
    const itemId = (await plan(a, id)).items[0].id;
    for (const [m, u, body] of [
      ['GET', `/api/playlists/${id}`],
      ['GET', `/api/playlists/${id}/present`],
      ['PUT', `/api/playlists/${id}`, { title: 'x' }],
      ['DELETE', `/api/playlists/${id}`],
      ['POST', `/api/playlists/${id}/duplicate`],
      ['POST', `/api/playlists/${id}/items`, { lessonIds: [la] }],
      ['PATCH', `/api/playlists/${id}/items/${itemId}`, { note: 'x' }],
      ['DELETE', `/api/playlists/${id}/items/${itemId}`],
      ['PUT', `/api/playlists/${id}/order`, { itemIds: [itemId] }],
    ] as const) {
      expect((await b.req(m, u, body)).statusCode, `${m} ${u}`).toBe(404);
    }
    const own = (await b.req('POST', '/api/playlists', { title: 'Theirs' })).json().id;
    expect((await b.req('POST', `/api/playlists/${own}/items`, { lessonIds: [la] })).statusCode).toBe(404);
    expect((await b.req('POST', '/api/playlists', { title: 'x', lessonIds: [la] })).statusCode).toBe(404);
    // An item id from another plan can't be edited through my own plan's URL.
    expect((await b.req('PATCH', `/api/playlists/${own}/items/${itemId}`, { note: 'x' })).statusCode).toBe(404);
    expect((await b.req('GET', '/api/playlists')).json().playlists.map((p: { title: string }) => p.title)).toEqual(['Theirs']);
  });
});
