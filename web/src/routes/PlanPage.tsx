import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowLeft, ArrowUp, GripVertical, MonitorPlay, NotebookText, Play, Plus, Share2, Trash2, X } from 'lucide-react';
import type { PlaylistItem } from '../api/client';
import { usePlaylist, usePlaylistActions } from '../api/hooks';
import { AddLessonsDialog } from '../components/PlanDialogs';
import { PlanShareDialog } from '../components/ShareDialog';
import { Dialog } from '../components/Dialog';
import { Alert, Button, Spinner, Textarea } from '../components/ui';
import { coverGradient } from '../lib/format';
import { startPresenting } from '../present/start';

export function PlanPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const plan = usePlaylist(id);
  const actions = usePlaylistActions(id);
  const [order, setOrder] = useState<string[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sharing, setSharing] = useState(false);

  // Local order wins between a drag and the server's confirmation.
  useEffect(() => setOrder(null), [plan.data]);
  const items = useMemo(() => {
    const all = plan.data?.items ?? [];
    if (!order) return all;
    const byId = new Map(all.map((i) => [i.id, i]));
    return order.map((x) => byId.get(x)).filter(Boolean) as PlaylistItem[];
  }, [plan.data, order]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const commit = (ids: string[]) => {
    setOrder(ids);
    actions.reorder.mutate(ids);
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = items.map((i) => i.id);
    commit(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length) return;
    commit(arrayMove(items.map((i) => i.id), from, to));
  };

  if (plan.isLoading) return <Spinner />;
  if (plan.error) return <Alert>{plan.error.message}</Alert>;
  const p = plan.data!.playlist;
  const playable = items.filter((i) => i.status === 'ok');
  // Index of each item among the playable ones (what the presenter counts).
  let n = 0;
  const playIndex = new Map(items.map((i) => [i.id, i.status === 'ok' ? n++ : -1]));
  const openNotes = () => window.open(`/present/plan/${id}/notes`, 'classdeck-notes', 'popup,width=960,height=720');

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link to="/plans" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text">
        <ArrowLeft className="size-4" /> Lesson plans
      </Link>

      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <InlineText
            label="Lesson plan name"
            value={p.title}
            onSave={(title) => actions.update.mutate({ title })}
            className="w-full rounded-lg bg-transparent px-1 -mx-1 text-2xl font-bold hover:bg-surface-2 focus:bg-surface sm:text-3xl"
          />
          <InlineText
            label="Description"
            multiline
            placeholder="Add a description (class, date, goals…)"
            value={p.description}
            onSave={(description) => actions.update.mutate({ description })}
            allowEmpty
            className="w-full resize-none rounded-lg bg-transparent px-1 -mx-1 text-muted hover:bg-surface-2 focus:bg-surface focus:text-text"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" disabled={!playable.length} onClick={() => startPresenting(navigate, `/present/plan/${id}`)}>
            <MonitorPlay className="size-5" /> Present
          </Button>
          <Button size="lg" variant="secondary" disabled={!playable.length} onClick={openNotes} title="Opens a window with your notes. Keep it on the laptop screen while the TV shows the lessons.">
            <NotebookText className="size-5" /> Presenter notes
          </Button>
          <Button size="lg" variant="secondary" onClick={() => setSharing(true)} aria-label="Share" title="Public link">
            <Share2 className="size-5" />
          </Button>
        </div>
      </div>

      {actions.reorder.error && <Alert>{actions.reorder.error.message}</Alert>}

      {items.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-border px-6 py-14 text-center">
          <p className="text-lg font-semibold">This lesson plan is empty</p>
          <p className="mt-1 text-muted">Add lessons from your library, then drag them into order.</p>
          <Button size="lg" className="mt-5" onClick={() => setAdding(true)}>
            <Plus className="size-5" /> Add lessons
          </Button>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted">Drag ⠿ to reorder (or focus it and use Space + arrow keys). Notes are for you only — they never appear on the TV.</p>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              <ol className="space-y-3">
                {items.map((it, i) => (
                  <SortableRow
                    key={it.id}
                    item={it}
                    index={i}
                    count={items.length}
                    onMove={(to) => move(i, to)}
                    onRemove={() => actions.removeItem.mutate(it.id)}
                    onPresent={() => startPresenting(navigate, `/present/plan/${id}?i=${playIndex.get(it.id)}`)}
                    onNote={(note) => actions.setNote.mutateAsync({ itemId: it.id, note })}
                  />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => setAdding(true)}>
              <Plus className="size-4.5" /> Add lessons
            </Button>
            <Button variant="ghost" className="ml-auto text-danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="size-4.5" /> Delete lesson plan
            </Button>
          </div>
        </>
      )}

      <PlanShareDialog playlistId={id} title={p.title} open={sharing} onClose={() => setSharing(false)} />
      <AddLessonsDialog
        open={adding}
        onClose={() => setAdding(false)}
        busy={actions.addLessons.isPending}
        error={actions.addLessons.error?.message}
        onAdd={(lessonIds) => actions.addLessons.mutate({ playlistId: id, lessonIds }, { onSuccess: () => setAdding(false) })}
      />
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete “${p.title}”?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => actions.remove.mutate(id, { onSuccess: () => navigate('/plans', { replace: true }) })}>
              Delete lesson plan
            </Button>
          </>
        }
      >
        <p>Only the plan and its notes are deleted. The lessons stay in your library.</p>
      </Dialog>
    </div>
  );
}

function SortableRow({
  item,
  index,
  count,
  onMove,
  onRemove,
  onPresent,
  onNote,
}: {
  item: PlaylistItem;
  index: number;
  count: number;
  onMove: (to: number) => void;
  onRemove: () => void;
  onPresent: () => void;
  onNote: (note: string) => Promise<unknown>;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const l = item.lesson;
  const title = l?.title ?? 'Lesson no longer available';
  const iconBtn = 'grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text disabled:opacity-30 disabled:pointer-events-none';
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex gap-3 rounded-2xl border bg-surface p-3 sm:p-4 ${isDragging ? 'z-10 border-brand shadow-xl' : 'border-border shadow-sm'} ${item.status !== 'ok' ? 'opacity-70' : ''}`}
    >
      <div className="flex flex-col items-center gap-1">
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${title} (position ${index + 1} of ${count})`}
          className="grid size-9 cursor-grab touch-none place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text active:cursor-grabbing"
        >
          <GripVertical className="size-5" />
        </button>
        <span className="text-lg font-bold tabular-nums text-muted">{index + 1}</span>
      </div>

      <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <div className="relative aspect-video overflow-hidden rounded-xl bg-surface-2">
          {l?.coverUrl ? (
            <img src={l.coverUrl} alt="" className="size-full object-cover" />
          ) : (
            <div className="size-full" style={{ background: coverGradient(item.lessonId) }} />
          )}
          {item.status === 'ok' && (
            <button
              type="button"
              onClick={onPresent}
              className="absolute inset-0 grid place-items-center bg-black/0 text-white opacity-0 transition hover:bg-black/40 hover:opacity-100 focus-visible:bg-black/40 focus-visible:opacity-100"
              aria-label={`Present from ${title}`}
              title="Present from here"
            >
              <Play className="size-10 fill-white" />
            </button>
          )}
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              {l ? (
                <Link to={`/lessons/${l.id}`} className="font-semibold hover:text-brand">
                  {l.title}
                </Link>
              ) : (
                <span className="font-semibold text-muted">{title}</span>
              )}
              {l && [...l.levels, ...l.skills].length > 0 && <p className="text-sm text-muted">{[...l.levels, ...l.skills].join(' · ')}</p>}
              {item.status === 'trashed' && (
                <p className="mt-1 text-sm font-semibold text-warn-text">
                  In the trash — skipped when presenting.{' '}
                  <Link to="/trash" className="underline">
                    Open trash
                  </Link>
                </p>
              )}
              {item.status === 'unavailable' && <p className="mt-1 text-sm font-semibold text-warn-text">You no longer have access to this lesson — skipped when presenting.</p>}
            </div>
            <div className="flex shrink-0">
              <button type="button" className={iconBtn} onClick={() => onMove(index - 1)} disabled={index === 0} aria-label={`Move ${title} up`} title="Move up">
                <ArrowUp className="size-4.5" />
              </button>
              <button type="button" className={iconBtn} onClick={() => onMove(index + 1)} disabled={index === count - 1} aria-label={`Move ${title} down`} title="Move down">
                <ArrowDown className="size-4.5" />
              </button>
              <button type="button" className={iconBtn} onClick={onRemove} aria-label={`Remove ${title} from this plan`} title="Remove from plan">
                <X className="size-4.5" />
              </button>
            </div>
          </div>
          <NoteField initial={item.note} onSave={onNote} label={`Teacher notes for ${title}`} />
        </div>
      </div>
    </li>
  );
}

/** Teacher note with autosave (debounced while typing, immediately on blur). */
function NoteField({ initial, onSave, label }: { initial: string; onSave: (note: string) => Promise<unknown>; label: string }) {
  const [text, setText] = useState(initial);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const saved = useRef(initial);
  const save = async (value: string) => {
    if (value === saved.current) return;
    setState('saving');
    try {
      await onSave(value);
      saved.current = value;
      setState('saved');
    } catch {
      setState('error');
    }
  };
  useEffect(() => {
    const t = setTimeout(() => save(text), 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return (
    <div>
      <Textarea
        aria-label={label}
        rows={text ? 3 : 1}
        maxLength={5000}
        value={text}
        placeholder="Teacher notes: what to say, questions to ask, timing…"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => save(text)}
        className="min-h-11 text-[0.9375rem]"
      />
      <p className="mt-1 h-4 text-xs text-muted" aria-live="polite">
        {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state === 'error' ? <span className="text-danger">Not saved — check your connection</span> : ''}
      </p>
    </div>
  );
}

/** Text that looks like a heading/paragraph but edits in place; saves on blur or Enter. */
function InlineText({
  value,
  onSave,
  label,
  className,
  multiline,
  placeholder,
  allowEmpty,
}: {
  value: string;
  onSave: (v: string) => void;
  label: string;
  className: string;
  multiline?: boolean;
  placeholder?: string;
  allowEmpty?: boolean;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => {
    const t = v.trim();
    if (t === value.trim() || (!t && !allowEmpty)) return setV(value);
    onSave(t);
  };
  const common = {
    'aria-label': label,
    value: v,
    placeholder,
    maxLength: multiline ? 5000 : 200,
    onBlur: commit,
    className: `${className} border-0 outline-none focus:ring-3 focus:ring-brand/20`,
  };
  return multiline ? (
    <Textarea {...common} rows={Math.min(4, Math.max(1, v.split('\n').length))} onChange={(e) => setV(e.target.value)} />
  ) : (
    <input
      {...common}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setV(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}
