import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APP, Client, setup } from './helpers.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => (t = await setup()));
afterEach(async () => t.close());

let seq = 0;
const mail = () => `u${seq++}-${Math.random().toString(36).slice(2, 7)}@x.test`;
async function signUp(name = 'Teacher', email = mail(), body: Record<string, string> = {}) {
  const c = new Client(t.app);
  const res = await c.req('POST', '/api/auth/register', { email, password: 'correct horse battery', name, ...body });
  if (res.statusCode === 200) await c.refreshCsrf();
  return Object.assign(c, { email, res, id: res.statusCode === 200 ? ((await c.req('GET', '/api/auth/me')).json().user.id as string) : '' });
}
const tokenOf = (url: string) => url.split('/').pop()!;

describe('admin access', () => {
  it('only admins can use admin endpoints', async () => {
    const admin = await signUp('Admin');
    const teacher = await signUp('Teacher');
    for (const [m, u, b] of [
      ['GET', '/api/admin/overview'],
      ['GET', '/api/admin/users'],
      ['POST', '/api/admin/users', { email: mail(), name: 'x' }],
      ['PATCH', `/api/admin/users/${admin.id}`, { status: 'locked' }],
      ['POST', `/api/admin/users/${admin.id}/reset-link`, {}],
      ['GET', '/api/admin/invites'],
      ['POST', '/api/admin/invites', { role: 'admin' }],
      ['PUT', '/api/admin/settings', { registrationMode: 'open' }],
      ['PUT', '/api/admin/taxonomy', { levels: [], skills: [] }],
      ['GET', '/api/admin/audit'],
    ] as const) {
      expect((await teacher.req(m, u, b)).statusCode, `${m} ${u}`).toBe(403);
    }
    expect((await admin.req('GET', '/api/admin/overview')).statusCode).toBe(200);
  });
});

describe('registration and invitations', () => {
  it('invite-only mode blocks open sign-up but accepts a valid invitation, once', async () => {
    const admin = await signUp('Admin');
    await admin.req('PUT', '/api/admin/settings', { registrationMode: 'invite' });
    expect((await signUp('Random')).res.statusCode).toBe(403);
    expect((await new Client(t.app).req('GET', '/api/auth/status')).json().registrationOpen).toBe(false);

    const { url } = (await admin.req('POST', '/api/admin/invites', { role: 'teacher' })).json();
    expect(url).toMatch(new RegExp(`^${APP}/join/[A-Za-z0-9_-]{43}$`));
    expect((await t.app.inject({ method: 'GET', url: `/api/auth/invite/${tokenOf(url)}` })).statusCode).toBe(200);
    const invited = await signUp('Invited', mail(), { inviteToken: tokenOf(url) });
    expect(invited.res.statusCode).toBe(200);
    expect((await signUp('Second', mail(), { inviteToken: tokenOf(url) })).res.statusCode).toBe(400); // single use
    expect((await admin.req('GET', '/api/admin/invites')).json().invites[0].status).toBe('used');
  });

  it('an invitation can be locked to one email and grant admin', async () => {
    const admin = await signUp('Admin');
    await admin.req('PUT', '/api/admin/settings', { registrationMode: 'invite' });
    const to = mail();
    const { url, emailed } = (await admin.req('POST', '/api/admin/invites', { email: to, role: 'admin' })).json();
    expect(emailed).toBe(true);
    expect(t.mailer.sent.at(-1)).toMatchObject({ to, subject: 'Admin invited you to ClassDeck' });
    expect((await signUp('Wrong', mail(), { inviteToken: tokenOf(url) })).res.statusCode).toBe(400);
    const ok = await signUp('Right', to, { inviteToken: tokenOf(url) });
    expect((await ok.req('GET', '/api/auth/me')).json().user.role).toBe('admin');
  });

  it('expired and revoked invitations do not work', async () => {
    const admin = await signUp('Admin');
    await admin.req('PUT', '/api/admin/settings', { registrationMode: 'invite' });
    const a = tokenOf((await admin.req('POST', '/api/admin/invites', {})).json().url);
    t.ctx.db.prepare("UPDATE auth_tokens SET expires_at = 1 WHERE kind = 'invite'").run();
    expect((await signUp('X', mail(), { inviteToken: a })).res.statusCode).toBe(400);
    const b = tokenOf((await admin.req('POST', '/api/admin/invites', {})).json().url);
    const id = (await admin.req('GET', '/api/admin/invites')).json().invites[0].id;
    await admin.req('DELETE', `/api/admin/invites/${id}`);
    expect((await signUp('Y', mail(), { inviteToken: b })).res.statusCode).toBe(400);
  });

  it('stores only a hash of invitation and reset tokens', async () => {
    const admin = await signUp('Admin');
    const tok = tokenOf((await admin.req('POST', '/api/admin/invites', {})).json().url);
    const dump = JSON.stringify(t.ctx.db.prepare('SELECT * FROM auth_tokens').all());
    expect(dump).not.toContain(tok);
  });
});

describe('admin user management', () => {
  it('creates an account with a set-password link; the admin never sees a password', async () => {
    const admin = await signUp('Admin');
    const email = mail();
    const r = (await admin.req('POST', '/api/admin/users', { email, name: 'New Teacher' })).json();
    expect(r.setPasswordUrl).toMatch(/\/reset\//);
    expect(t.mailer.sent.at(-1)).toMatchObject({ to: email, subject: 'Your ClassDeck account' });
    const anon = new Client(t.app);
    expect((await anon.req('GET', `/api/auth/reset/${tokenOf(r.setPasswordUrl)}`)).json()).toMatchObject({ email, name: 'New Teacher' });
    expect((await anon.req('POST', '/api/auth/reset', { token: tokenOf(r.setPasswordUrl), password: 'my new password' })).statusCode).toBe(200);
    await anon.refreshCsrf();
    expect((await anon.req('GET', '/api/auth/me')).json().user.email).toBe(email);
    expect((await new Client(t.app).login(email, 'my new password')).statusCode).toBe(200);
  });

  it('locking signs the user out everywhere and blocks sign-in; unlocking restores access', async () => {
    const admin = await signUp('Admin');
    const teacher = await signUp('Teacher');
    await admin.req('PATCH', `/api/admin/users/${teacher.id}`, { status: 'locked' });
    expect((await teacher.req('GET', '/api/auth/me')).statusCode).toBe(401);
    expect(t.ctx.db.prepare('SELECT COUNT(*) FROM sessions WHERE user_id = ?').pluck().get(teacher.id)).toBe(0);
    expect((await new Client(t.app).login(teacher.email)).statusCode).toBe(403);
    await admin.req('PATCH', `/api/admin/users/${teacher.id}`, { status: 'active' });
    expect((await new Client(t.app).login(teacher.email)).statusCode).toBe(200);
  });

  it('protects against locking yourself out or removing the last admin', async () => {
    const admin = await signUp('Admin');
    const other = await signUp('Other');
    expect((await admin.req('PATCH', `/api/admin/users/${admin.id}`, { status: 'locked' })).statusCode).toBe(400);
    expect((await admin.req('PATCH', `/api/admin/users/${admin.id}`, { role: 'teacher' })).statusCode).toBe(400);
    await admin.req('PATCH', `/api/admin/users/${other.id}`, { role: 'admin' });
    expect((await other.req('PATCH', `/api/admin/users/${admin.id}`, { role: 'teacher' })).statusCode).toBe(200);
    // Now `other` is the only admin and can't be demoted by anyone (including via lock).
    expect((await other.req('PATCH', `/api/admin/users/${other.id}`, { role: 'teacher' })).statusCode).toBe(400);
  });

  it('sets quotas that are enforced', async () => {
    const admin = await signUp('Admin');
    const teacher = await signUp('Teacher');
    await admin.req('PATCH', `/api/admin/users/${teacher.id}`, { quotaMb: 10 });
    const users = (await admin.req('GET', '/api/admin/users')).json().users;
    expect(users.find((u: { id: string }) => u.id === teacher.id).quotaBytes).toBe(10 * 1024 * 1024);
    const big = (c: string) => '<p>' + c.repeat(6 * 1024 * 1024) + '</p>';
    expect((await teacher.req('POST', '/api/lessons', { html: big('a') })).statusCode).toBe(200);
    expect((await teacher.req('POST', '/api/lessons', { html: big('b') })).statusCode).toBe(413);
  });

  it('admin reset link works and replaces older links', async () => {
    const admin = await signUp('Admin');
    const teacher = await signUp('Teacher');
    const first = tokenOf((await admin.req('POST', `/api/admin/users/${teacher.id}/reset-link`, { sendEmail: false })).json().url);
    const second = tokenOf((await admin.req('POST', `/api/admin/users/${teacher.id}/reset-link`, { sendEmail: false })).json().url);
    const anon = new Client(t.app);
    expect((await anon.req('POST', '/api/auth/reset', { token: first, password: 'aaaaaaaa1' })).statusCode).toBe(400);
    expect((await anon.req('POST', '/api/auth/reset', { token: second, password: 'aaaaaaaa1' })).statusCode).toBe(200);
    expect((await teacher.req('GET', '/api/auth/me')).statusCode).toBe(401); // old sessions ended
  });
});

describe('forgot password', () => {
  it('emails a one-hour link to existing accounts, answers the same for unknown ones', async () => {
    const teacher = await signUp('Teacher');
    const anon = new Client(t.app);
    const a = await anon.req('POST', '/api/auth/forgot', { email: teacher.email });
    const b = await anon.req('POST', '/api/auth/forgot', { email: 'nobody@x.test' });
    expect(a.statusCode).toBe(200);
    expect(b.statusCode).toBe(200);
    expect(a.json()).toEqual(b.json());
    expect(t.mailer.sent).toHaveLength(1);
    const link = /(http\S+\/reset\/[A-Za-z0-9_-]{43})/.exec(t.mailer.sent[0].text)![1];
    expect((await anon.req('POST', '/api/auth/reset', { token: tokenOf(link), password: 'brand new pass' })).statusCode).toBe(200);
    expect((await new Client(t.app).req('POST', '/api/auth/reset', { token: tokenOf(link), password: 'again again' })).statusCode).toBe(400); // used
  });
});

describe('profile', () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a3e3a0a50000000049454e44ae426082', 'hex');

  it('changes name, password (other devices signed out), and avatar', async () => {
    const me = await signUp('Old Name');
    const otherDevice = new Client(t.app);
    await otherDevice.login(me.email);
    await me.req('PUT', '/api/me', { name: 'New Name' });
    expect((await me.req('GET', '/api/auth/me')).json().user.name).toBe('New Name');

    expect((await me.req('POST', '/api/me/password', { current: 'wrong', password: 'new password 1' })).statusCode).toBe(400);
    expect((await me.req('POST', '/api/me/password', { current: 'correct horse battery', password: 'new password 1' })).statusCode).toBe(200);
    expect((await me.req('GET', '/api/auth/me')).statusCode).toBe(200);
    expect((await otherDevice.req('GET', '/api/auth/me')).statusCode).toBe(401);

    expect((await me.upload('/api/me/avatar', 'a.png', PNG)).statusCode).toBe(200);
    const url = (await me.req('GET', '/api/auth/me')).json().user.avatarUrl;
    expect((await me.req('GET', url)).headers['content-type']).toBe('image/png');
    expect((await me.upload('/api/me/avatar', 'a.svg', '<svg onload="alert(1)"/>')).statusCode).toBe(400);
  });
});

describe('settings and taxonomy', () => {
  it('renames and removes levels, relabelling lessons', async () => {
    const admin = await signUp('Admin');
    const { id } = (await admin.req('POST', '/api/lessons', { html: '<p>x</p>', title: 'L' })).json();
    await admin.req('PUT', `/api/lessons/${id}`, { levels: ['Kids', 'A1'], skills: ['Game'] });
    const s = (await admin.req('GET', '/api/admin/settings')).json();
    const levels = s.levels.filter((l: string) => l !== 'A1').map((l: string) => (l === 'Kids' ? { name: 'Kids Club', from: 'Kids' } : { name: l, from: l }));
    const r = (await admin.req('PUT', '/api/admin/taxonomy', { levels: [...levels, { name: 'Teens' }], skills: s.skills.map((x: string) => ({ name: x, from: x })) })).json();
    expect(r).toMatchObject({ renamed: 1, removed: 1 });
    expect((await admin.req('GET', `/api/lessons/${id}`)).json().lesson.levels).toEqual(['Kids Club']);
    const cfg = (await admin.req('GET', '/api/config')).json();
    expect(cfg.levels).toContain('Teens');
    expect(cfg.levels).not.toContain('A1');
    expect((await admin.req('PUT', `/api/lessons/${id}`, { levels: ['A1'] })).statusCode).toBe(400);
    expect((await admin.req('PUT', '/api/admin/taxonomy', { levels: [{ name: 'X' }, { name: 'x' }], skills: [] })).statusCode).toBe(400);
  });

  it('turning off the school library hides it immediately', async () => {
    const admin = await signUp('Admin');
    const other = await signUp('Other');
    const { id } = (await admin.req('POST', '/api/lessons', { html: '<p>x</p>' })).json();
    await admin.req('PUT', `/api/lessons/${id}/school`, { published: true });
    expect((await other.req('GET', `/api/lessons/${id}`)).statusCode).toBe(200);
    await admin.req('PUT', '/api/admin/settings', { schoolLibrary: false });
    expect((await other.req('GET', `/api/lessons/${id}`)).statusCode).toBe(404);
    expect((await other.req('GET', '/api/config')).json().schoolLibrary).toBe(false);
  });

  it('audit log records admin actions and can be filtered', async () => {
    const admin = await signUp('Admin');
    const teacher = await signUp('Teacher');
    await admin.req('PATCH', `/api/admin/users/${teacher.id}`, { status: 'locked' });
    const log = (await admin.req('GET', '/api/admin/audit?action=admin.')).json();
    expect(log.entries[0]).toMatchObject({ action: 'admin.user_update', target: teacher.id, actor_name: 'Admin' });
    const mine = (await admin.req('GET', `/api/admin/audit?userId=${teacher.id}`)).json();
    expect(mine.entries.every((e: { action: string }) => e.action.startsWith('user.') || e.action.startsWith('auth.'))).toBe(true);
  });
});
