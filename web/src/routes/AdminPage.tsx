import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { ArrowDown, ArrowUp, Check, Copy, KeyRound, Lock, LockOpen, MailPlus, MoreHorizontal, Plus, Trash2, UserPlus, X } from 'lucide-react';
import type { AdminUser } from '../api/client';
import { useAdminActions, useAdminInvites, useAdminOverview, useAdminSettings, useAdminUsers, useAudit, useMe } from '../api/hooks';
import { Avatar } from '../components/Avatar';
import { Dialog } from '../components/Dialog';
import { Menu } from '../components/Menu';
import { Alert, Button, Field, Input, Spinner } from '../components/ui';
import { formatBytes, timeAgo } from '../lib/format';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'people', label: 'People' },
  { id: 'invites', label: 'Invitations' },
  { id: 'settings', label: 'Settings' },
  { id: 'activity', label: 'Activity' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const selectCls = 'h-10 rounded-xl border border-border bg-surface px-3 text-[15px] focus:border-brand focus:ring-3 focus:ring-brand/20 focus:outline-none';

export function AdminPage() {
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'overview') as Tab;
  if (me && me.role !== 'admin') return <Navigate to="/" replace />;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold sm:text-3xl">Administration</h1>
      <div role="tablist" aria-label="Administration sections" className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setParams(t.id === 'overview' ? {} : { tab: t.id }, { replace: true })}
            className={`-mb-px border-b-2 px-4 py-2.5 text-[15px] font-semibold whitespace-nowrap ${
              tab === t.id ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-text'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'overview' && <Overview />}
        {tab === 'people' && <People />}
        {tab === 'invites' && <Invites />}
        {tab === 'settings' && <Settings />}
        {tab === 'activity' && <Activity />}
      </div>
    </div>
  );
}

function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex gap-2">
      <label className="min-w-0 flex-1">
        <span className="sr-only">{label}</span>
        <Input readOnly value={value} onFocus={(e) => e.target.select()} className="font-mono text-sm" />
      </label>
      <Button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
          } catch {
            /* HTTP: the field is selectable instead */
          }
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? <Check className="size-4.5" /> : <Copy className="size-4.5" />} {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-surface p-5">
      <p className="text-sm font-semibold text-muted">{label}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
    </div>
  );
}

function Overview() {
  const o = useAdminOverview();
  if (o.isLoading) return <Spinner />;
  if (o.error) return <Alert>{o.error.message}</Alert>;
  const d = o.data!;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Teachers" value={d.users} hint={d.lockedUsers ? `${d.lockedUsers} locked` : undefined} />
        <Stat label="Lessons" value={d.lessons} />
        <Stat label="Lesson plans" value={d.plans} />
        <Stat label="Storage on disk" value={formatBytes(d.storageBytes)} hint="All lessons, versions and images" />
      </div>
      {!d.email && (
        <Alert kind="warn">
          Email is not set up, so invitations and password links can’t be sent automatically — copy them and send them yourself (Zalo, Teams…). Set SMTP_* in the server’s .env to enable email.
        </Alert>
      )}
      {d.pendingInvites > 0 && <Alert kind="info">{d.pendingInvites} invitation(s) not used yet.</Alert>}
    </div>
  );
}

// ---------------- People ----------------

function People() {
  const users = useAdminUsers();
  const { data: me } = useMe();
  const actions = useAdminActions();
  const [adding, setAdding] = useState(false);
  const [quotaFor, setQuotaFor] = useState<AdminUser | null>(null);
  const [linkFor, setLinkFor] = useState<AdminUser | null>(null);
  const err = actions.updateUser.error;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted">{users.data ? `${users.data.length} people` : ' '}</p>
        <Button onClick={() => setAdding(true)}>
          <UserPlus className="size-4.5" /> Add a teacher
        </Button>
      </div>
      {err && <Alert>{err.message}</Alert>}
      {users.isLoading && <Spinner />}
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
        {users.data?.map((u) => {
          const pct = Math.min(100, Math.round((u.usedBytes / u.quotaBytes) * 100));
          const self = u.id === me?.id;
          return (
            <li key={u.id} className={`flex flex-wrap items-center gap-x-4 gap-y-3 p-4 ${u.status === 'locked' ? 'bg-surface-2/60' : ''}`}>
              <Avatar id={u.id} name={u.name} url={u.avatarUrl} size={40} />
              <div className="min-w-48 flex-1">
                <p className="font-semibold">
                  {u.name} {self && <span className="text-sm font-normal text-muted">(you)</span>}
                  {u.status === 'locked' && <span className="ml-2 rounded-full bg-danger-soft px-2 py-0.5 text-xs font-bold text-danger">Locked</span>}
                </p>
                <p className="truncate text-sm text-muted">{u.email}</p>
                <p className="text-xs text-muted">
                  {u.lessons} lessons · {u.lastLoginAt ? `last sign-in ${timeAgo(u.lastLoginAt)}` : 'never signed in'}
                </p>
              </div>
              <div className="w-40">
                <button type="button" onClick={() => setQuotaFor(u)} className="w-full text-left" title="Change storage limit">
                  <span className="block text-sm tabular-nums">
                    {formatBytes(u.usedBytes)} / {formatBytes(u.quotaBytes)}
                  </span>
                  <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <span className={`block h-full ${pct > 90 ? 'bg-danger' : 'bg-brand'}`} style={{ width: `${pct}%` }} />
                  </span>
                </button>
              </div>
              <select
                aria-label={`Role of ${u.name}`}
                className={selectCls}
                value={u.role}
                disabled={self}
                onChange={(e) => actions.updateUser.mutate({ id: u.id, role: e.target.value as AdminUser['role'] })}
              >
                <option value="teacher">Teacher</option>
                <option value="admin">Administrator</option>
              </select>
              <Menu
                label={`Actions for ${u.name}`}
                trigger={<MoreHorizontal className="size-5" />}
                items={[
                  { label: 'Password link…', icon: <KeyRound className="size-4" />, onSelect: () => setLinkFor(u) },
                  { label: 'Storage limit…', icon: <ArrowUp className="size-4" />, onSelect: () => setQuotaFor(u) },
                  ...(self
                    ? []
                    : u.status === 'active'
                      ? [{ label: 'Lock account', icon: <Lock className="size-4" />, danger: true, onSelect: () => actions.updateUser.mutate({ id: u.id, status: 'locked' }) }]
                      : [{ label: 'Unlock account', icon: <LockOpen className="size-4" />, onSelect: () => actions.updateUser.mutate({ id: u.id, status: 'active' }) }]),
                ]}
              />
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted">
        Locking signs the person out at once and stops their public links; their lessons are kept. Administrators never see passwords — use “Password link” to let
        someone choose a new one.
      </p>
      <AddUserDialog open={adding} onClose={() => setAdding(false)} />
      <QuotaDialog user={quotaFor} onClose={() => setQuotaFor(null)} />
      <PasswordLinkDialog user={linkFor} onClose={() => setLinkFor(null)} />
    </div>
  );
}

function AddUserDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { createUser } = useAdminActions();
  const { data: o } = useAdminOverview();
  const [f, setF] = useState({ name: '', email: '', role: 'teacher' as 'teacher' | 'admin', sendEmail: true });
  useEffect(() => {
    if (open) {
      setF({ name: '', email: '', role: 'teacher', sendEmail: true });
      createUser.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const done = createUser.data;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={done ? 'Account created' : 'Add a teacher'}
      footer={
        done ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={!f.name.trim() || !f.email.trim() || createUser.isPending} onClick={() => createUser.mutate({ ...f, name: f.name.trim(), email: f.email.trim() })}>
              Create account
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="space-y-3">
          <p>
            {done.emailed ? `We emailed ${f.email} a link to choose a password.` : 'Send this link to the teacher so they can choose a password.'} It works once, for 7
            days.
          </p>
          <CopyField value={done.setPasswordUrl} label="Set-password link" />
        </div>
      ) : (
        <div className="space-y-4">
          {createUser.error && <Alert>{createUser.error.message}</Alert>}
          <Field label="Name">
            <Input autoFocus value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Email">
            <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="Role">
            <select className={`${selectCls} h-11 w-full`} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as 'teacher' | 'admin' })}>
              <option value="teacher">Teacher</option>
              <option value="admin">Administrator</option>
            </select>
          </Field>
          {o?.email && (
            <label className="flex items-center gap-2.5">
              <input type="checkbox" className="size-4.5 accent-[var(--color-brand)]" checked={f.sendEmail} onChange={(e) => setF({ ...f, sendEmail: e.target.checked })} />
              Email them a link to choose a password
            </label>
          )}
        </div>
      )}
    </Dialog>
  );
}

function QuotaDialog({ user, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const { updateUser } = useAdminActions();
  const [mb, setMb] = useState('');
  useEffect(() => {
    if (user) {
      setMb(String(Math.round(user.quotaBytes / 1024 / 1024)));
      updateUser.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  return (
    <Dialog
      open={Boolean(user)}
      onClose={onClose}
      title={`Storage limit for ${user?.name ?? ''}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!Number(mb) || updateUser.isPending} onClick={() => user && updateUser.mutate({ id: user.id, quotaMb: Math.round(Number(mb)) }, { onSuccess: onClose })}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {updateUser.error && <Alert>{updateUser.error.message}</Alert>}
        <Field label="Limit in MB" hint={user ? `Currently using ${formatBytes(user.usedBytes)}. 1024 MB = 1 GB.` : undefined}>
          <Input type="number" min={10} step={10} value={mb} onChange={(e) => setMb(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

function PasswordLinkDialog({ user, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const { resetLink } = useAdminActions();
  const { data: o } = useAdminOverview();
  const [sendEmail, setSendEmail] = useState(true);
  useEffect(() => {
    if (user) resetLink.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  const done = resetLink.data;
  return (
    <Dialog
      open={Boolean(user)}
      onClose={onClose}
      title={`New password for ${user?.name ?? ''}`}
      footer={
        done ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => user && resetLink.mutate({ id: user.id, sendEmail: Boolean(o?.email && sendEmail) })} disabled={resetLink.isPending}>
              Create link
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="space-y-3">
          <p>{done.emailed ? `We emailed the link to ${user?.email}.` : 'Send this link to them.'} It works once, for 3 days. Any older link stops working.</p>
          <CopyField value={done.url} label="Password link" />
        </div>
      ) : (
        <div className="space-y-3">
          {resetLink.error && <Alert>{resetLink.error.message}</Alert>}
          <p>This makes a one-time link where {user?.name} can choose a new password. Their current password keeps working until they use it.</p>
          {o?.email && (
            <label className="flex items-center gap-2.5">
              <input type="checkbox" className="size-4.5 accent-[var(--color-brand)]" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />
              Also email it to {user?.email}
            </label>
          )}
        </div>
      )}
    </Dialog>
  );
}

// ---------------- Invitations ----------------

function Invites() {
  const invites = useAdminInvites();
  const { data: o } = useAdminOverview();
  const { invite, revokeInvite } = useAdminActions();
  const [f, setF] = useState({ email: '', role: 'teacher' as 'teacher' | 'admin', sendEmail: true });
  const status = { pending: 'Not used yet', used: 'Used', expired: 'Expired' };
  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-2xl border border-border bg-surface p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <MailPlus className="size-5 text-brand" /> Invite a teacher
        </h2>
        <p className="text-sm text-muted">An invitation link works once, for 7 days, even when sign-up is invitation-only. Leave the email empty for a link anyone can use once.</p>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            invite.mutate({ email: f.email.trim() || undefined, role: f.role, sendEmail: f.sendEmail });
          }}
        >
          <label className="min-w-56 flex-1">
            <span className="sr-only">Email (optional)</span>
            <Input type="email" placeholder="teacher@school.edu (optional)" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </label>
          <select aria-label="Role" className={`${selectCls} h-11`} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as 'teacher' | 'admin' })}>
            <option value="teacher">Teacher</option>
            <option value="admin">Administrator</option>
          </select>
          <Button type="submit" disabled={invite.isPending}>
            Create invitation
          </Button>
        </form>
        {o?.email && f.email && (
          <label className="flex items-center gap-2.5 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={f.sendEmail} onChange={(e) => setF({ ...f, sendEmail: e.target.checked })} />
            Email the invitation
          </label>
        )}
        {invite.error && <Alert>{invite.error.message}</Alert>}
        {invite.data && (
          <div className="space-y-2">
            <Alert kind="info">{invite.data.emailed ? 'Invitation emailed. You can also copy the link:' : 'Copy this link and send it to the teacher:'}</Alert>
            <CopyField value={invite.data.url} label="Invitation link" />
          </div>
        )}
      </section>

      {invites.isLoading && <Spinner />}
      {invites.data && invites.data.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
          {invites.data.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-48 flex-1">
                <p className="font-semibold">{i.email ?? 'Any email'}</p>
                <p className="text-sm text-muted">
                  {i.role === 'admin' ? 'Administrator' : 'Teacher'} · by {i.createdBy ?? '—'} · {timeAgo(i.createdAt)}
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-bold ${i.status === 'pending' ? 'bg-brand-soft text-brand-text' : i.status === 'used' ? 'bg-ok/10 text-ok' : 'bg-surface-2 text-muted'}`}
              >
                {status[i.status]}
              </span>
              {i.status === 'pending' && (
                <Button variant="ghost" size="sm" onClick={() => revokeInvite.mutate(i.id)} aria-label={`Cancel invitation for ${i.email ?? 'any email'}`}>
                  <X className="size-4" /> Cancel
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------- Settings ----------------

function Settings() {
  const s = useAdminSettings();
  const { settings } = useAdminActions();
  if (s.isLoading) return <Spinner />;
  if (s.error) return <Alert>{s.error.message}</Alert>;
  const d = s.data!;
  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-2xl border border-border bg-surface p-5">
        <h2 className="font-semibold">Who can create an account?</h2>
        <div role="radiogroup" aria-label="Sign-up" className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ['open', 'Anyone with the address', 'Teachers sign up by themselves. Good while your team is joining.'],
              ['invite', 'Invited people only', 'New accounts need an invitation link or must be added by an administrator.'],
            ] as const
          ).map(([value, title, hint]) => (
            <button
              key={value}
              role="radio"
              aria-checked={d.registrationMode === value}
              onClick={() => settings.mutate({ registrationMode: value })}
              className={`rounded-xl border p-4 text-left ${d.registrationMode === value ? 'border-brand bg-brand-soft' : 'border-border hover:bg-surface-2'}`}
            >
              <span className="block font-semibold">{title}</span>
              <span className="block text-sm text-muted">{hint}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-surface p-5">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            className="mt-1 size-5 accent-[var(--color-brand)]"
            checked={settings.isPending && settings.variables?.schoolLibrary !== undefined ? settings.variables.schoolLibrary : d.schoolLibrary}
            onChange={(e) => settings.mutate({ schoolLibrary: e.target.checked })}
          />
          <span>
            <span className="block font-semibold">School library</span>
            <span className="block text-sm text-muted">Teachers can publish lessons that every teacher can find, present and copy. Turning this off hides the library at once (nothing is deleted).</span>
          </span>
        </label>
      </section>
      {settings.error && <Alert>{settings.error.message}</Alert>}

      <TaxonomyEditor levels={d.levels} skills={d.skills} />
    </div>
  );
}

type Row = { key: number; name: string; from?: string };
let rowKey = 0;
const toRows = (names: string[]): Row[] => names.map((n) => ({ key: rowKey++, name: n, from: n }));

function TaxonomyEditor({ levels, skills }: { levels: string[]; skills: string[] }) {
  const { taxonomy } = useAdminActions();
  const [lv, setLv] = useState(() => toRows(levels));
  const [sk, setSk] = useState(() => toRows(skills));
  useEffect(() => setLv(toRows(levels)), [levels]);
  useEffect(() => setSk(toRows(skills)), [skills]);
  const dirty = JSON.stringify(lv.map((r) => r.name)) !== JSON.stringify(levels) || JSON.stringify(sk.map((r) => r.name)) !== JSON.stringify(skills);
  const removed = [...levels.filter((l) => !lv.some((r) => r.from === l)), ...skills.filter((x) => !sk.some((r) => r.from === x))];

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-surface p-5">
      <div>
        <h2 className="font-semibold">Levels / classes and skills</h2>
        <p className="text-sm text-muted">The labels teachers can put on lessons. Renaming one relabels every lesson that has it.</p>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <ListEditor title="Levels / classes" rows={lv} onChange={setLv} />
        <ListEditor title="Skills" rows={sk} onChange={setSk} />
      </div>
      {removed.length > 0 && <Alert kind="warn">Removing {removed.join(', ')} also removes {removed.length === 1 ? 'it' : 'them'} from every lesson.</Alert>}
      {taxonomy.error && <Alert>{taxonomy.error.message}</Alert>}
      {taxonomy.isSuccess && !dirty && (
        <Alert kind="info">
          Saved. {taxonomy.data.renamed} lesson label(s) renamed, {taxonomy.data.removed} removed.
        </Alert>
      )}
      <div className="flex gap-2">
        <Button
          disabled={!dirty || taxonomy.isPending || [...lv, ...sk].some((r) => !r.name.trim())}
          onClick={() =>
            taxonomy.mutate({
              levels: lv.map((r) => ({ name: r.name.trim(), from: r.from })),
              skills: sk.map((r) => ({ name: r.name.trim(), from: r.from })),
            })
          }
        >
          Save labels
        </Button>
        {dirty && (
          <Button
            variant="ghost"
            onClick={() => {
              setLv(toRows(levels));
              setSk(toRows(skills));
            }}
          >
            Undo changes
          </Button>
        )}
      </div>
    </section>
  );
}

function ListEditor({ title, rows, onChange }: { title: string; rows: Row[]; onChange: (r: Row[]) => void }) {
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const ib = 'grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text disabled:opacity-30';
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-muted">{title}</h3>
      <ul className="space-y-1.5">
        {rows.map((r, i) => (
          <li key={r.key} className="flex items-center gap-1">
            <label className="flex-1">
              <span className="sr-only">
                {title} {i + 1}
              </span>
              <Input value={r.name} maxLength={40} onChange={(e) => onChange(rows.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)))} className="h-10" />
            </label>
            <button type="button" className={ib} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${r.name} up`}>
              <ArrowUp className="size-4" />
            </button>
            <button type="button" className={ib} onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Move ${r.name} down`}>
              <ArrowDown className="size-4" />
            </button>
            <button type="button" className={`${ib} hover:text-danger`} onClick={() => onChange(rows.filter((x) => x.key !== r.key))} aria-label={`Remove ${r.name}`}>
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <Button variant="ghost" size="sm" onClick={() => onChange([...rows, { key: rowKey++, name: '' }])}>
        <Plus className="size-4" /> Add
      </Button>
    </div>
  );
}

// ---------------- Activity ----------------

const ACTIONS: Record<string, string> = {
  'auth.login': 'Signed in',
  'auth.login_failed': 'Failed sign-in',
  'auth.login_locked': 'Sign-in blocked (locked)',
  'auth.password_change': 'Changed password',
  'auth.password_reset': 'Reset password',
  'auth.reset_requested': 'Asked for a password reset',
  'user.register': 'Created an account',
  'lesson.create': 'Created a lesson',
  'lesson.upload': 'Uploaded a lesson',
  'lesson.replace': 'Uploaded a new version',
  'lesson.restore_version': 'Restored a version',
  'lesson.delete': 'Moved a lesson to the trash',
  'lesson.restore': 'Restored a lesson from the trash',
  'lesson.purge': 'Deleted a lesson forever',
  'lesson.duplicate': 'Copied a lesson',
  'trash.empty': 'Emptied the trash',
  'share.add': 'Shared a lesson',
  'share.change': 'Changed sharing permission',
  'share.remove': 'Stopped sharing a lesson',
  'share.leave': 'Removed a shared lesson',
  'link.create': 'Created a public link',
  'link.revoke': 'Turned off a public link',
  'school.publish': 'Published to the school library',
  'school.unpublish': 'Removed from the school library',
  'playlist.create': 'Created a lesson plan',
  'playlist.delete': 'Deleted a lesson plan',
  'admin.user_create': 'Added an account',
  'admin.user_update': 'Changed an account',
  'admin.password_reset_link': 'Made a password link',
  'admin.invite': 'Invited someone',
  'admin.invite_revoke': 'Cancelled an invitation',
  'admin.settings': 'Changed settings',
  'admin.taxonomy': 'Changed levels/skills',
};
const FILTERS = [
  ['', 'All activity'],
  ['auth.', 'Sign-ins & passwords'],
  ['lesson.', 'Lessons'],
  ['share.', 'Sharing'],
  ['link.', 'Public links'],
  ['admin.', 'Administration'],
] as const;

function Activity() {
  const users = useAdminUsers();
  const [userId, setUserId] = useState('');
  const [action, setAction] = useState('');
  const log = useAudit({ userId: userId || undefined, action: action || undefined });
  const entries = log.data?.pages.flatMap((p) => p.entries) ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <select aria-label="Filter by person" className={selectCls} value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">Everyone</option>
          {users.data?.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <select aria-label="Filter by kind" className={selectCls} value={action} onChange={(e) => setAction(e.target.value)}>
          {FILTERS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {log.isLoading && <Spinner />}
      {log.error && <Alert>{log.error.message}</Alert>}
      <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-muted">
            <tr>
              <th className="px-4 py-2.5 font-semibold">When</th>
              <th className="px-4 py-2.5 font-semibold">Who</th>
              <th className="px-4 py-2.5 font-semibold">What</th>
              <th className="px-4 py-2.5 font-semibold">IP address</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {entries.map((e) => (
              <tr key={e.id} className={e.action === 'auth.login_failed' ? 'bg-danger-soft/50' : ''}>
                <td className="px-4 py-2.5 whitespace-nowrap tabular-nums" title={new Date(e.at).toLocaleString()}>
                  {new Date(e.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                </td>
                <td className="px-4 py-2.5">{e.actor_name ?? (e.action === 'auth.login_failed' ? <span className="text-muted">{e.target}</span> : '—')}</td>
                <td className="px-4 py-2.5">{ACTIONS[e.action] ?? e.action}</td>
                <td className="px-4 py-2.5 text-muted tabular-nums">{e.ip ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {log.data && entries.length === 0 && <p className="p-6 text-center text-muted">Nothing recorded.</p>}
      </div>
      {log.hasNextPage && (
        <Button variant="secondary" onClick={() => log.fetchNextPage()} disabled={log.isFetchingNextPage}>
          Show older
        </Button>
      )}
    </div>
  );
}
