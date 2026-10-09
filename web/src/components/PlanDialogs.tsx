import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Check, ListPlus, Search } from 'lucide-react';
import { useLessons, usePlaylistActions, usePlaylists } from '../api/hooks';
import { coverGradient } from '../lib/format';
import { Dialog } from './Dialog';
import { useToast } from './Toast';
import { Alert, Button, Field, Input, Spinner } from './ui';

/** Pick several lessons from the library (search + checkboxes). */
export function AddLessonsDialog({
  open,
  onClose,
  onAdd,
  busy,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (lessonIds: string[]) => void;
  busy?: boolean;
  error?: string;
}) {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (open) {
      setPicked([]);
      setQ('');
    }
  }, [open]);
  const lessons = useLessons({ q: debounced || undefined });
  const list = useMemo(() => lessons.data?.pages.flatMap((p) => p.lessons) ?? [], [lessons.data]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add lessons"
      wide
      footer={
        <>
          <span className="mr-auto self-center text-sm text-muted">{picked.length ? `${picked.length} selected — added in the order you picked them` : 'Select one or more lessons'}</span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!picked.length || busy} onClick={() => onAdd(picked)}>
            {busy ? 'Adding…' : `Add ${picked.length || ''} lesson${picked.length === 1 ? '' : 's'}`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <label className="relative block">
          <span className="sr-only">Search lessons</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted" />
          <Input type="search" autoFocus placeholder="Search your library…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-11" />
        </label>
        {lessons.isLoading && <Spinner />}
        {lessons.data && list.length === 0 && <p className="py-8 text-center text-muted">No lessons found.</p>}
        <ul className="space-y-1.5">
          {list.map((l) => {
            const n = picked.indexOf(l.id);
            return (
              <li key={l.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={n >= 0}
                  onClick={() => toggle(l.id)}
                  className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left transition-colors ${
                    n >= 0 ? 'border-brand bg-brand-soft' : 'border-border hover:bg-surface-2'
                  }`}
                >
                  <span className={`grid size-7 shrink-0 place-items-center rounded-lg border-2 text-sm font-bold ${n >= 0 ? 'border-brand bg-brand text-white dark:text-[#2a1a24]' : 'border-border'}`}>
                    {n >= 0 ? n + 1 : ''}
                  </span>
                  <span className="aspect-video w-20 shrink-0 overflow-hidden rounded-md">
                    {l.coverUrl ? <img src={l.coverUrl} alt="" className="size-full object-cover" /> : <span className="block size-full" style={{ background: coverGradient(l.id) }} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{l.title}</span>
                    <span className="block truncate text-sm text-muted">{[...l.levels, ...l.skills].join(' · ')}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {lessons.hasNextPage && (
          <Button variant="ghost" className="w-full" onClick={() => lessons.fetchNextPage()} disabled={lessons.isFetchingNextPage}>
            Show more
          </Button>
        )}
      </div>
    </Dialog>
  );
}

/** From a lesson: add it to an existing lesson plan or a new one. */
export function AddToPlanDialog({ lessonId, lessonTitle, open, onClose }: { lessonId: string; lessonTitle: string; open: boolean; onClose: () => void }) {
  const plans = usePlaylists();
  const { create, addLessons } = usePlaylistActions();
  const toast = useToast();
  const navigate = useNavigate();
  const [target, setTarget] = useState<string>('new');
  const [title, setTitle] = useState('');
  useEffect(() => {
    if (open) {
      setTarget(plans.data?.[0]?.id ?? 'new');
      setTitle('');
      create.reset();
      addLessons.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const done = (planId: string, planTitle: string) => {
    onClose();
    toast(`Added to “${planTitle}”`, { label: 'Open', run: () => navigate(`/plans/${planId}`) });
  };
  const submit = () => {
    if (target === 'new') {
      if (!title.trim()) return;
      create.mutate({ title: title.trim(), lessonIds: [lessonId] }, { onSuccess: (r) => done(r.id, title.trim()) });
    } else {
      const p = plans.data?.find((x) => x.id === target);
      addLessons.mutate({ playlistId: target, lessonIds: [lessonId] }, { onSuccess: () => done(target, p?.title ?? 'lesson plan') });
    }
  };
  const err = create.error ?? addLessons.error;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Add “${lessonTitle}” to a lesson plan`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={(target === 'new' && !title.trim()) || create.isPending || addLessons.isPending}>
            <ListPlus className="size-4.5" /> Add
          </Button>
        </>
      }
    >
      <div className="space-y-2" role="radiogroup" aria-label="Lesson plan">
        {err && <Alert>{err.message}</Alert>}
        {plans.data?.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={target === p.id}
            onClick={() => setTarget(p.id)}
            className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left ${target === p.id ? 'border-brand bg-brand-soft' : 'border-border hover:bg-surface-2'}`}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{p.title}</span>
              <span className="text-sm text-muted">
                {p.itemCount} lesson{p.itemCount === 1 ? '' : 's'}
              </span>
            </span>
            {target === p.id && <Check className="size-5 text-brand" />}
          </button>
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={target === 'new'}
          onClick={() => setTarget('new')}
          className={`w-full rounded-xl border px-4 py-3 text-left font-semibold ${target === 'new' ? 'border-brand bg-brand-soft' : 'border-border hover:bg-surface-2'}`}
        >
          + New lesson plan
        </button>
        {target === 'new' && (
          <form
            className="pt-2"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Field label="Name">
              <Input autoFocus value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Monday 6A – Animals" />
            </Field>
          </form>
        )}
      </div>
    </Dialog>
  );
}
