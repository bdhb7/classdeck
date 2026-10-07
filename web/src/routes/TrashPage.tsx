import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, RotateCcw, Trash2 } from 'lucide-react';
import { useTrash, useTrashActions } from '../api/hooks';
import { Dialog } from '../components/Dialog';
import { Alert, Button, Spinner } from '../components/ui';
import { coverGradient, formatBytes, timeAgo } from '../lib/format';

export function TrashPage() {
  const trash = useTrash();
  const { restore, purge, empty } = useTrashActions();
  const [confirm, setConfirm] = useState<{ id: string; title: string } | 'all' | null>(null);
  const err = restore.error ?? purge.error ?? empty.error;

  if (trash.isLoading) return <Spinner />;
  if (trash.error) return <Alert>{trash.error.message}</Alert>;
  const { days, lessons } = trash.data!;
  const daysLeft = (purgeAt: number) => Math.max(0, Math.ceil((purgeAt - Date.now()) / 86400_000));

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text">
        <ArrowLeft className="size-4" /> My Library
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Trash</h1>
          <p className="mt-1 text-muted">Deleted lessons stay here for {days} days, then they are removed for good.</p>
        </div>
        {lessons.length > 0 && (
          <Button variant="danger" onClick={() => setConfirm('all')}>
            <Trash2 className="size-4.5" /> Empty trash
          </Button>
        )}
      </div>
      {err && <Alert>{err.message}</Alert>}
      {lessons.length === 0 && <p className="rounded-3xl border-2 border-dashed border-border py-16 text-center text-muted">The trash is empty.</p>}

      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
        {lessons.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-4 p-4">
            <div className="aspect-video w-28 shrink-0 overflow-hidden rounded-lg">
              {l.coverUrl ? (
                <img src={l.coverUrl} alt="" className="size-full object-cover opacity-80" />
              ) : (
                <div className="size-full opacity-80" style={{ background: coverGradient(l.id) }} />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{l.title}</p>
              <p className="text-sm text-muted">
                Deleted {timeAgo(l.deletedAt)} · {formatBytes(l.size)} · removed for good in {daysLeft(l.purgeAt)} day{daysLeft(l.purgeAt) === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => restore.mutate(l.id)} disabled={restore.isPending}>
                <RotateCcw className="size-4.5" /> Restore
              </Button>
              <Button variant="ghost" onClick={() => setConfirm({ id: l.id, title: l.title })} aria-label={`Delete ${l.title} forever`}>
                Delete forever
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <Dialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm === 'all' ? 'Empty the trash?' : 'Delete forever?'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (confirm === 'all') empty.mutate();
                else if (confirm) purge.mutate(confirm.id);
                setConfirm(null);
              }}
            >
              {confirm === 'all' ? `Delete ${lessons.length} lesson${lessons.length === 1 ? '' : 's'} forever` : 'Delete forever'}
            </Button>
          </>
        }
      >
        <p>
          {confirm === 'all' ? 'All lessons in the trash' : confirm ? `“${confirm.title}”` : ''} and {confirm === 'all' ? 'their' : 'its'} version history will be
          permanently deleted. This can’t be undone.
        </p>
      </Dialog>
    </div>
  );
}
