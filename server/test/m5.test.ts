import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Writable } from 'node:stream';
import { Client, setup } from './helpers.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => (t = await setup()));
afterEach(async () => t.close());

let seq = 0;
async function teacher(name = 'Teacher') {
  const c = new Client(t.app);
  const email = `u${seq++}-${Math.random().toString(36).slice(2, 7)}@x.test`;
  await c.register(email, 'correct horse battery', name);
  return Object.assign(c, { email, id: (await c.req('GET', '/api/auth/me')).json().user.id as string });
}
const lesson = async (c: Client, title: string) => (await c.req('POST', '/api/lessons', { html: `<h1>${title}</h1>`, title })).json().id as string;
const share = (owner: Client, id: string, email: string, permission: 'view' | 'edit') => owner.req('POST', `/api/lessons/${id}/shares`, { email, permission });
const pathOf = (u: string) => new URL(u).pathname;

describe('sharing with people', () => {
  it('permission matrix: owner / edit / view / none', async () => {
    const owner = await teacher('Owner');
    const editor = await teacher('Editor');
    const viewer = await teacher('Viewer');
    const stranger = await teacher('Stranger');
    const id = await lesson(owner, 'Shared lesson');
    expect((await share(owner, id, editor.email, 'edit')).statusCode).toBe(200);
    expect((await share(owner, id, viewer.email.toUpperCase(), 'view')).statusCode).toBe(200);

    const can = async (c: Client, method: string, url: string, body?: unknown) => (await c.req(method, url, body)).statusCode < 400;
    const matrix = async (c: Client) => ({
      view: await can(c, 'GET', `/api/lessons/${id}/view`),
      details: await can(c, 'GET', `/api/lessons/${id}`),
      source: await can(c, 'GET', `/api/lessons/${id}/source`),
      edit: await can(c, 'PUT', `/api/lessons/${id}`, { html: `<h1>${Math.random()}</h1>` }),
      history: await can(c, 'GET', `/api/lessons/${id}/versions`),
      manageShares: await can(c, 'GET', `/api/lessons/${id}/shares`),
      link: await can(c, 'POST', `/api/lessons/${id}/link`, {}),
      school: await can(c, 'PUT', `/api/lessons/${id}/school`, { published: false }),
    });
    expect(await matrix(owner)).toEqual({ view: true, details: true, source: true, edit: true, history: true, manageShares: true, link: true, school: true });
    expect(await matrix(editor)).toEqual({ view: true, details: true, source: true, edit: true, history: true, manageShares: false, link: false, school: false });
    expect(await matrix(viewer)).toEqual({ view: true, details: true, source: false, edit: false, history: false, manageShares: false, link: false, school: false });
    expect(await matrix(stranger)).toEqual({ view: false, details: false, source: false, edit: false, history: false, manageShares: false, link: false, school: false });

    // Only the owner can delete; others get 404.
    for (const c of [editor, viewer, stranger]) expect((await c.req('DELETE', `/api/lessons/${id}`)).statusCode).toBe(404);

    const d = (await viewer.req('GET', `/api/lessons/${id}`)).json();
    expect(d).toMatchObject({ canEdit: false, isOwner: false, lesson: { permission: 'view', owner: { name: 'Owner' } } });
  });

  it('"Shared with me" lists lessons shared with me; leaving removes it; owner can change or revoke', async () => {
    const owner = await teacher('Owner');
    const me = await teacher('Me');
    const a = await lesson(owner, 'A');
    const b = await lesson(owner, 'B');
    await share(owner, a, me.email, 'view');
    await share(owner, b, me.email, 'edit');
    const shared = async () => (await me.req('GET', '/api/lessons?scope=shared')).json().lessons.map((l: { title: string }) => l.title).sort();
    expect(await shared()).toEqual(['A', 'B']);
    expect((await me.req('GET', '/api/lessons')).json().lessons.map((l: { title: string }) => l.title)).not.toContain('A');

    expect((await me.req('DELETE', `/api/lessons/${a}/shares/${me.id}`)).statusCode).toBe(200); // leave
    expect(await shared()).toEqual(['B']);

    await owner.req('PATCH', `/api/lessons/${b}/shares/${me.id}`, { permission: 'view' });
    expect((await me.req('PUT', `/api/lessons/${b}`, { title: 'x' })).statusCode).toBe(404);
    await owner.req('DELETE', `/api/lessons/${b}/shares/${me.id}`);
    expect((await me.req('GET', `/api/lessons/${b}`)).statusCode).toBe(404);
  });

  it('cannot share with unknown emails, yourself, or someone else\'s lesson; cannot remove others from a lesson you don\'t own', async () => {
    const owner = await teacher();
    const other = await teacher();
    const third = await teacher();
    const id = await lesson(owner, 'L');
    expect((await share(owner, id, 'nobody@x.test', 'view')).statusCode).toBe(404);
    expect((await share(owner, id, owner.email, 'view')).statusCode).toBe(400);
    expect((await share(other, id, third.email, 'view')).statusCode).toBe(404);
    await share(owner, id, other.email, 'edit');
    await share(owner, id, third.email, 'view');
    expect((await other.req('DELETE', `/api/lessons/${id}/shares/${third.id}`)).statusCode).toBe(404); // editor can't manage people
    expect((await share(other, id, third.email, 'edit')).statusCode).toBe(404);
  });

  it('notifies the recipient in the app and by email (once), with escaped content', async () => {
    const owner = await teacher('Ms <b>Lan</b>');
    const me = await teacher('Me');
    const id = await lesson(owner, 'Animals & "Pets"');
    await share(owner, id, me.email, 'view');
    await share(owner, id, me.email, 'edit'); // permission change: no second notification
    const n = (await me.req('GET', '/api/notifications')).json();
    expect(n.unread).toBe(1);
    expect(n.items[0]).toMatchObject({ kind: 'lesson_shared', data: { lessonId: id, title: 'Animals & "Pets"', by: 'Ms <b>Lan</b>' } });
    await me.req('POST', '/api/notifications/read');
    expect((await me.req('GET', '/api/notifications')).json().unread).toBe(0);

    expect(t.mailer.sent).toHaveLength(1);
    const mail = t.mailer.sent[0];
    expect(mail.to).toBe(me.email);
    expect(mail.html).toContain('Ms &lt;b&gt;Lan&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>Lan</b>');
    expect(mail.text).toContain(`http://app.test/lessons/${id}`);
  });

  it('"Save a copy" makes an independent lesson owned by me', async () => {
    const owner = await teacher();
    const me = await teacher();
    const id = await lesson(owner, 'Original');
    await share(owner, id, me.email, 'view');
    const copy = (await me.req('POST', `/api/lessons/${id}/duplicate`)).json().id;
    const c = (await me.req('GET', `/api/lessons/${copy}`)).json();
    expect(c).toMatchObject({ isOwner: true, lesson: { title: 'Original', permission: 'owner' } });
    await me.req('PUT', `/api/lessons/${copy}`, { html: '<h1>Mine now</h1>' });
    expect((await owner.req('GET', `/api/lessons/${id}/source`)).json().html).toBe('<h1>Original</h1>');
  });

  it('shared lessons can go into my lesson plans', async () => {
    const owner = await teacher();
    const me = await teacher();
    const id = await lesson(owner, 'Shared');
    await share(owner, id, me.email, 'view');
    const plan = (await me.req('POST', '/api/playlists', { title: 'P', lessonIds: [id] })).json().id;
    expect((await me.req('GET', `/api/playlists/${plan}/present`)).json().items).toHaveLength(1);
    await owner.req('DELETE', `/api/lessons/${id}/shares/${me.id}`);
    const p = (await me.req('GET', `/api/playlists/${plan}`)).json();
    expect(p.items[0]).toMatchObject({ status: 'unavailable', lesson: null });
    expect((await me.req('GET', `/api/playlists/${plan}/present`)).json().items).toHaveLength(0);
  });
});

describe('public links', () => {
  const tokenOf = (url: string) => url.split('/s/')[1];

  it('works without signing in, never includes notes, and can be revoked or replaced', async () => {
    const owner = await teacher();
    const id = await lesson(owner, 'Public lesson');
    const link = (await owner.req('POST', `/api/lessons/${id}/link`, {})).json().link;
    expect(link.url).toMatch(/^http:\/\/app\.test\/s\/[A-Za-z0-9_-]{43}$/);
    expect(link.expiresAt).toBeNull();

    const anon = await t.app.inject({ method: 'GET', url: `/api/public/${tokenOf(link.url)}` });
    expect(anon.statusCode).toBe(200);
    const body = anon.json();
    expect(body).toMatchObject({ kind: 'lesson', title: 'Public lesson' });
    expect((await t.content.inject({ method: 'GET', url: pathOf(body.items[0].contentUrl) })).body).toContain('Public lesson');

    // Replacing the link invalidates the old URL.
    const link2 = (await owner.req('POST', `/api/lessons/${id}/link`, { expiresInDays: 7 })).json().link;
    expect((await t.app.inject({ method: 'GET', url: `/api/public/${tokenOf(link.url)}` })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: `/api/public/${tokenOf(link2.url)}` })).statusCode).toBe(200);
    expect(link2.expiresAt - Date.now()).toBeGreaterThan(6.9 * 86400_000);

    await owner.req('DELETE', `/api/lessons/${id}/link`);
    expect((await t.app.inject({ method: 'GET', url: `/api/public/${tokenOf(link2.url)}` })).statusCode).toBe(404);
  });

  it('stops working when expired, when the lesson is trashed, or when the owner is locked', async () => {
    const owner = await teacher();
    const id = await lesson(owner, 'L');
    const get = (tok: string) => t.app.inject({ method: 'GET', url: `/api/public/${tok}` });
    const tok = tokenOf((await owner.req('POST', `/api/lessons/${id}/link`, { expiresInDays: 1 })).json().link.url);
    expect((await get(tok)).statusCode).toBe(200);
    t.ctx.db.prepare('UPDATE share_links SET expires_at = ? WHERE token = ?').run(Date.now() - 1, tok);
    expect((await get(tok)).statusCode).toBe(404);

    const tok2 = tokenOf((await owner.req('POST', `/api/lessons/${id}/link`, {})).json().link.url);
    await owner.req('DELETE', `/api/lessons/${id}`);
    expect((await get(tok2)).statusCode).toBe(404);
    await owner.req('POST', `/api/trash/${id}/restore`);
    expect((await get(tok2)).statusCode).toBe(200);

    t.ctx.db.prepare("UPDATE users SET status = 'locked' WHERE id = ?").run(owner.id);
    expect((await get(tok2)).statusCode).toBe(404);
    for (const bad of ['short', 'x'.repeat(43), '../../etc/passwd']) expect((await get(encodeURIComponent(bad))).statusCode).toBe(404);
  });

  it('lesson plan links show playable lessons without teacher notes', async () => {
    const owner = await teacher();
    const [a, b] = [await lesson(owner, 'A'), await lesson(owner, 'B')];
    const plan = (await owner.req('POST', '/api/playlists', { title: 'Plan', lessonIds: [a, b] })).json().id;
    const item = (await owner.req('GET', `/api/playlists/${plan}`)).json().items[0].id;
    await owner.req('PATCH', `/api/playlists/${plan}/items/${item}`, { note: 'SECRET NOTE' });
    await owner.req('DELETE', `/api/lessons/${b}`);
    const tok = tokenOf((await owner.req('POST', `/api/playlists/${plan}/link`, {})).json().link.url);
    const res = await t.app.inject({ method: 'GET', url: `/api/public/${tok}` });
    expect(res.json()).toMatchObject({ kind: 'playlist', title: 'Plan', items: [{ title: 'A' }] });
    expect(res.body).not.toContain('SECRET NOTE');
  });

  it('only the owner manages links', async () => {
    const owner = await teacher();
    const editor = await teacher();
    const id = await lesson(owner, 'L');
    await share(owner, id, editor.email, 'edit');
    expect((await editor.req('POST', `/api/lessons/${id}/link`, {})).statusCode).toBe(404);
    expect((await editor.req('DELETE', `/api/lessons/${id}/link`)).statusCode).toBe(404);
    const plan = (await owner.req('POST', '/api/playlists', { title: 'P' })).json().id;
    expect((await editor.req('POST', `/api/playlists/${plan}/link`, {})).statusCode).toBe(404);
    expect((await editor.req('GET', `/api/playlists/${plan}/link`)).statusCode).toBe(404);
  });
});

describe('school library', () => {
  it('published lessons are viewable by every teacher, not editable; unpublish removes access', async () => {
    const owner = await teacher('Owner');
    const other = await teacher();
    const id = await lesson(owner, 'School lesson');
    await owner.req('PUT', `/api/lessons/${id}/school`, { published: true });
    const school = (await other.req('GET', '/api/lessons?scope=school')).json().lessons;
    expect(school.map((l: { title: string }) => l.title)).toEqual(['School lesson']);
    expect(school[0]).toMatchObject({ permission: 'view', owner: { name: 'Owner' }, schoolShared: true });
    expect((await other.req('GET', `/api/lessons/${id}/view`)).statusCode).toBe(200);
    expect((await other.req('PUT', `/api/lessons/${id}`, { title: 'x' })).statusCode).toBe(404);
    await owner.req('PUT', `/api/lessons/${id}/school`, { published: false });
    expect((await other.req('GET', `/api/lessons/${id}/view`)).statusCode).toBe(404);
  });

  it('can be turned off', async () => {
    await t.close();
    t = await setup({ SCHOOL_LIBRARY: 'false' });
    const owner = await teacher();
    const id = await lesson(owner, 'L');
    expect((await owner.req('PUT', `/api/lessons/${id}/school`, { published: true })).statusCode).toBe(403);
    expect((await owner.req('GET', '/api/lessons?scope=school')).statusCode).toBe(404);
  });
});

describe('logs', () => {
  it('do not contain public-link tokens', async () => {
    await t.close();
    const lines: string[] = [];
    const stream = new Writable({ write: (chunk, _e, cb) => (lines.push(String(chunk)), cb()) });
    t = await setup({}, { logger: { level: 'info', stream } as never });
    const owner = await teacher();
    const id = await lesson(owner, 'L');
    const url = (await owner.req('POST', `/api/lessons/${id}/link`, {})).json().link.url as string;
    const tok = tokenOf(url);
    await t.app.inject({ method: 'GET', url: `/api/public/${tok}` });
    expect(lines.join('').length).toBeGreaterThan(0);
    expect(lines.join('')).not.toContain(tok);
    expect(lines.join('')).toContain('/api/public/[token]');
  });
  const tokenOf = (url: string) => url.split('/s/')[1];
});

describe('favorites across scopes', () => {
  it('include shared lessons I starred, and drop them when the share is removed', async () => {
    const owner = await teacher();
    const me = await teacher();
    const id = await lesson(owner, 'Shared fav');
    const mine = await lesson(me, 'My fav');
    await share(owner, id, me.email, 'view');
    await me.req('PUT', `/api/lessons/${id}/favorite`, { favorite: true });
    await me.req('PUT', `/api/lessons/${mine}/favorite`, { favorite: true });
    const favs = async () => (await me.req('GET', '/api/lessons?favorite=1')).json().lessons.map((l: { title: string }) => l.title).sort();
    expect(await favs()).toEqual(['My fav', 'Shared fav']);
    await owner.req('DELETE', `/api/lessons/${id}/shares/${me.id}`);
    expect(await favs()).toEqual(['My fav']);
  });
});

describe('sharing summary in the library', () => {
  it('tells the owner who else can open each lesson; others see null', async () => {
    const owner = await teacher('Owner');
    const friend = await teacher('Friend');
    const id = await lesson(owner, 'Shared one');
    await lesson(owner, 'Private one');
    const summary = async () =>
      Object.fromEntries(((await owner.req('GET', '/api/lessons')).json().lessons as { title: string; sharing: unknown }[]).map((l) => [l.title, l.sharing]));

    expect(await summary()).toEqual({
      'Shared one': { people: 0, link: false, school: false },
      'Private one': { people: 0, link: false, school: false },
    });
    await share(owner, id, friend.email, 'view');
    await owner.req('POST', `/api/lessons/${id}/link`, { expiresInDays: null });
    expect((await summary())['Shared one']).toEqual({ people: 1, link: true, school: false });
    expect((await owner.req('GET', `/api/lessons/${id}`)).json().lesson.sharing).toEqual({ people: 1, link: true, school: false });

    const theirs = (await friend.req('GET', '/api/lessons?scope=shared')).json().lessons;
    expect(theirs[0].sharing).toBeNull();

    await owner.req('DELETE', `/api/lessons/${id}/link`);
    expect((await summary())['Shared one']).toEqual({ people: 1, link: false, school: false });
  });
});
