import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Globe, Link2, RefreshCw, School, UserPlus, X } from 'lucide-react';
import type { PublicLink } from '../api/client';
import { useConfig, useLinkActions, usePlanLink, useShareActions, useShares } from '../api/hooks';
import { Dialog } from './Dialog';
import { Alert, Button, Input, Spinner } from './ui';

const selectCls = 'h-11 rounded-xl border border-border bg-surface px-3 text-[0.9375rem] focus:border-brand focus:ring-3 focus:ring-brand/20 focus:outline-none';

const EXPIRY = [
  { value: '', label: 'Never expires' },
  { value: '1', label: 'Expires in 1 day' },
  { value: '7', label: 'Expires in 7 days' },
  { value: '30', label: 'Expires in 30 days' },
  { value: '90', label: 'Expires in 90 days' },
];

/** Owner-only: share a lesson with people, by public link, and in the school library. */
export function ShareDialog({ lessonId, title, open, onClose }: { lessonId: string; title: string; open: boolean; onClose: () => void }) {
  const shares = useShares(lessonId, open);
  const actions = useShareActions(lessonId);
  const { data: cfg } = useConfig();
  const [email, setEmail] = useState('');
  const [perm, setPerm] = useState<'view' | 'edit'>('view');
  const [added, setAdded] = useState('');

  useEffect(() => {
    if (open) {
      setEmail('');
      setAdded('');
      actions.add.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    actions.add.mutate(
      { email: email.trim(), permission: perm },
      {
        onSuccess: () => {
          setAdded(email.trim());
          setEmail('');
        },
      },
    );
  };
  const err = actions.add.error ?? actions.change.error ?? actions.remove.error ?? actions.school.error;

  return (
    <Dialog open={open} onClose={onClose} title={`Share “${title}”`} wide footer={<Button onClick={onClose}>Done</Button>}>
      {shares.error ? (
        <Alert>{shares.error.message}</Alert>
      ) : !shares.data ? (
        <Spinner />
      ) : (
        <div className="space-y-7">
          <section className="space-y-3">
            <h3 className="flex items-center gap-2 font-semibold">
              <UserPlus className="size-5 text-brand" /> Share with teachers
            </h3>
            <form onSubmit={submit} className="flex flex-wrap gap-2">
              <label className="min-w-56 flex-1">
                <span className="sr-only">Teacher's email</span>
                <Input type="email" placeholder="colleague@school.edu" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <select aria-label="Permission" className={selectCls} value={perm} onChange={(e) => setPerm(e.target.value as 'view' | 'edit')}>
                <option value="view">Can view</option>
                <option value="edit">Can edit</option>
              </select>
              <Button type="submit" disabled={!email.trim() || actions.add.isPending}>
                Share
              </Button>
            </form>
            {err && <Alert>{err.message}</Alert>}
            {added && !actions.add.error && (
              <Alert kind="info">
                Shared with {added}.{cfg?.email ? ' They will get an email and a notification.' : ' They will see it under “Shared with me”.'}
              </Alert>
            )}
            {shares.data!.people.length > 0 && (
              <ul className="divide-y divide-border rounded-xl border border-border">
                {shares.data!.people.map((p) => (
                  <li key={p.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft font-bold text-brand-text" aria-hidden>
                      {p.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{p.name}</span>
                      <span className="block truncate text-sm text-muted">{p.email}</span>
                    </span>
                    <select
                      aria-label={`Permission for ${p.name}`}
                      className={`${selectCls} h-9`}
                      value={p.permission}
                      onChange={(e) => actions.change.mutate({ userId: p.userId, permission: e.target.value as 'view' | 'edit' })}
                    >
                      <option value="view">Can view</option>
                      <option value="edit">Can edit</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => actions.remove.mutate(p.userId)}
                      className="grid size-9 place-items-center rounded-lg text-muted hover:bg-danger-soft hover:text-danger"
                      aria-label={`Stop sharing with ${p.name}`}
                      title="Stop sharing"
                    >
                      <X className="size-4.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-sm text-muted">“Can edit” lets them change the code and details. Only you can delete the lesson or manage sharing.</p>
          </section>

          <LinkSection kind="lessons" id={lessonId} link={shares.data!.link} />

          {shares.data!.schoolLibrary && (
            <section className="space-y-2">
              <h3 className="flex items-center gap-2 font-semibold">
                <School className="size-5 text-brand" /> School library
              </h3>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 hover:bg-surface-2">
                <input
                  type="checkbox"
                  className="mt-1 size-5 accent-[var(--color-brand)]"
                  checked={actions.school.isPending ? Boolean(actions.school.variables) : shares.data!.schoolShared}
                  onChange={(e) => actions.school.mutate(e.target.checked)}
                />
                <span>
                  <span className="block font-semibold">Publish to the school library</span>
                  <span className="block text-sm text-muted">Every teacher can find, present and save a copy of it. They can’t change your version.</span>
                </span>
              </label>
            </section>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** Public, present-only link for a lesson or a lesson plan. */
export function LinkSection({ kind, id, link }: { kind: 'lessons' | 'playlists'; id: string; link: PublicLink | null }) {
  const actions = useLinkActions(kind, id);
  const [expiry, setExpiry] = useState('');
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
    } catch {
      // Clipboard API needs HTTPS; fall back to selecting the text.
      (document.getElementById(`link-${id}`) as HTMLInputElement | null)?.select();
      document.execCommand?.('copy');
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const err = actions.create.error ?? actions.revoke.error;
  const what = kind === 'lessons' ? 'lesson' : 'lesson plan';

  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 font-semibold">
        <Globe className="size-5 text-brand" /> Public link
      </h3>
      <p className="text-sm text-muted">Anyone with the link can present this {what} — no account needed. They can’t see the code{kind === 'playlists' ? ' or your notes' : ''}, or change anything.</p>
      {err && <Alert>{err.message}</Alert>}
      {link ? (
        <>
          <div className="flex gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Public link</span>
              <Input id={`link-${id}`} readOnly value={link.url} onFocus={(e) => e.target.select()} className="font-mono text-sm" />
            </label>
            <Button onClick={copy}>
              {copied ? <Check className="size-4.5" /> : <Copy className="size-4.5" />} {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <p className="text-sm text-muted">
            {link.expiresAt ? `Expires ${new Date(link.expiresAt).toLocaleString()}.` : 'Never expires.'} Created {new Date(link.createdAt).toLocaleDateString()}.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => actions.create.mutate(expiry ? Number(expiry) : null)} title="Make a new link; the current one stops working">
              <RefreshCw className="size-4" /> New link
            </Button>
            <select aria-label="Expiry for a new link" className={`${selectCls} h-9 text-sm`} value={expiry} onChange={(e) => setExpiry(e.target.value)}>
              {EXPIRY.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <Button variant="danger" size="sm" className="ml-auto" onClick={() => actions.revoke.mutate()}>
              Turn off link
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <select aria-label="Link expiry" className={selectCls} value={expiry} onChange={(e) => setExpiry(e.target.value)}>
            {EXPIRY.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <Button variant="secondary" onClick={() => actions.create.mutate(expiry ? Number(expiry) : null)} disabled={actions.create.isPending}>
            <Link2 className="size-4.5" /> Create public link
          </Button>
        </div>
      )}
    </section>
  );
}

export function PlanShareDialog({ playlistId, title, open, onClose }: { playlistId: string; title: string; open: boolean; onClose: () => void }) {
  const link = usePlanLink(playlistId, open);
  return (
    <Dialog open={open} onClose={onClose} title={`Share “${title}”`} wide footer={<Button onClick={onClose}>Done</Button>}>
      {link.error ? <Alert>{link.error.message}</Alert> : link.data === undefined ? <Spinner /> : <LinkSection kind="playlists" id={playlistId} link={link.data} />}
    </Dialog>
  );
}
