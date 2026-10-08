import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Copy, ListVideo, MonitorPlay, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import type { PlaylistSummary } from '../api/client';
import { usePlaylistActions, usePlaylists } from '../api/hooks';
import { Dialog } from '../components/Dialog';
import { Menu } from '../components/Menu';
import { useToast } from '../components/Toast';
import { Alert, Button, Field, Input, Spinner } from '../components/ui';
import { coverGradient, timeAgo } from '../lib/format';
import { startPresenting } from '../present/start';

export function PlansPage() {
  const plans = usePlaylists();
  const { create } = usePlaylistActions();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');

  const submit = () =>
    title.trim() && create.mutate({ title: title.trim() }, { onSuccess: (r) => navigate(`/plans/${r.id}`) });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold sm:text-3xl">Lesson plans</h1>
        <p className="mt-1 max-w-2xl text-muted">Put lessons in order for a class — warm-up, vocabulary, game, exit quiz — and present them one after another.</p>
      </div>

      {plans.error && <Alert>{plans.error.message}</Alert>}
      {plans.isLoading && <Spinner />}
      {plans.data && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(17rem,100%),1fr))] gap-5">
          {/* "New" tile: first slot of the grid, a square about half the size of a plan card. */}
          <li className="grid min-h-40 items-center justify-items-start">
            <button
              type="button"
              onClick={() => {
                setTitle('');
                create.reset();
                setCreating(true);
              }}
              className="flex aspect-square w-1/2 min-w-36 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand/50 bg-brand-soft/60 p-3 text-center font-semibold text-brand-text transition-colors hover:border-brand hover:bg-brand-soft"
            >
              <span className="grid size-12 place-items-center rounded-full bg-brand text-white shadow-sm dark:text-[#2a1a24]">
                <Plus className="size-7" />
              </span>
              New lesson plan
            </button>
          </li>
          {plans.data.map((p) => (
            <PlanCard key={p.id} plan={p} />
          ))}
        </ul>
      )}
      {plans.data?.length === 0 && (
        <p className="flex items-center gap-2 text-muted">
          <ListVideo className="size-5 text-brand" /> No lesson plans yet. Create one, add lessons from your library, then present the whole class with Next / Previous.
        </p>
      )}

      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title="New lesson plan"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={!title.trim() || create.isPending}>
              Create
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="space-y-3"
        >
          <Field label="Name">
            <Input autoFocus value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Monday 6A – Animals" />
          </Field>
          {create.error && <Alert>{create.error.message}</Alert>}
        </form>
      </Dialog>
    </div>
  );
}

function PlanCard({ plan }: { plan: PlaylistSummary }) {
  const navigate = useNavigate();
  const { duplicate, remove } = usePlaylistActions();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const covers = plan.covers;
  return (
    <li className="flex flex-col rounded-2xl border border-border bg-surface shadow-sm transition-shadow hover:shadow-md">
      <Link to={`/plans/${plan.id}`} className="relative block aspect-video overflow-hidden rounded-t-2xl bg-surface-2" aria-label={`Open ${plan.title}`}>
        {covers.length === 0 ? (
          <div className="grid size-full place-items-center p-4 text-center" style={{ background: coverGradient(plan.id) }}>
            <span className="line-clamp-3 text-xl font-bold text-white drop-shadow-sm">{plan.title}</span>
          </div>
        ) : (
          <div className={`grid size-full gap-0.5 ${covers.length > 1 ? 'grid-cols-2' : ''} ${covers.length > 2 ? 'grid-rows-2' : ''}`}>
            {covers.map((c, i) =>
              c.url ? (
                <img key={i} src={c.url} alt="" loading="lazy" className={`size-full object-cover ${covers.length === 3 && i === 0 ? 'row-span-2' : ''}`} />
              ) : (
                <div key={i} className={covers.length === 3 && i === 0 ? 'row-span-2' : ''} style={{ background: coverGradient(c.lessonId) }} />
              ),
            )}
          </div>
        )}
        <span className="absolute right-2 bottom-2 rounded-full bg-black/65 px-2.5 py-1 text-xs font-bold text-white backdrop-blur">
          {plan.itemCount} lesson{plan.itemCount === 1 ? '' : 's'}
        </span>
      </Link>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0">
          <Link to={`/plans/${plan.id}`} className="line-clamp-2 font-semibold hover:text-brand">
            {plan.title}
          </Link>
          <p className="mt-0.5 text-sm text-muted">Edited {timeAgo(plan.updatedAt)}</p>
        </div>
        <div className="mt-auto flex gap-2">
          <button
            type="button"
            disabled={!plan.itemCount}
            onClick={() => startPresenting(navigate, `/present/plan/${plan.id}`)}
            className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-brand font-semibold text-white hover:bg-brand-hover disabled:opacity-50 dark:text-[#2a1a24]"
          >
            <MonitorPlay className="size-5" /> Present
          </button>
          <Menu
            label={`More actions for ${plan.title}`}
            trigger={<MoreHorizontal className="size-5" />}
            items={[
              { label: 'Duplicate', icon: <Copy className="size-4" />, onSelect: () => duplicate.mutate(plan.id, { onSuccess: () => toast(`Copied “${plan.title}”`) }) },
              { label: 'Delete', icon: <Trash2 className="size-4" />, danger: true, onSelect: () => setConfirm(true) },
            ]}
          />
        </div>
      </div>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Delete “${plan.title}”?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => remove.mutate(plan.id, { onSuccess: () => setConfirm(false) })}>
              Delete lesson plan
            </Button>
          </>
        }
      >
        <p>Only the plan is deleted. The lessons in it stay in your library.</p>
      </Dialog>
    </li>
  );
}
