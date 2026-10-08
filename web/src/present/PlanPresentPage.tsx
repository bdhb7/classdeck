import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usePresentPlaylist } from '../api/hooks';
import type { BridgeMessage } from '../components/LessonFrame';
import { Presenter } from './PresentPage';
import { openPlanChannel, type PlanMessage } from './planChannel';

export function PlanPresentPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const data = usePresentPlaylist(id);
  const items = data.data?.items ?? [];
  const [index, setIndex] = useState(() => Math.max(0, Number(new URLSearchParams(location.search).get('i')) || 0));
  const startedAt = useRef(Date.now());
  const total = items.length;
  const current = items[Math.min(index, Math.max(0, total - 1))];

  const exit = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (location.key !== 'default') navigate(-1);
    else navigate(`/plans/${id}`, { replace: true });
  }, [navigate, location.key, id]);

  const go = useCallback((i: number) => setIndex((cur) => (total ? Math.min(total - 1, Math.max(0, i)) : cur)), [total]);
  const next = useCallback(() => setIndex((i) => Math.min(Math.max(0, total - 1), i + 1)), [total]);
  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  // Keep ?i= in the URL so a reload resumes at the same lesson.
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('i', String(index));
    window.history.replaceState(window.history.state, '', url);
  }, [index]);

  // Presenter-notes window sync.
  const channel = useRef<ReturnType<typeof openPlanChannel> | null>(null);
  const stateRef = useRef({ index, total });
  stateRef.current = { index, total };
  useEffect(() => {
    const ch = openPlanChannel(id, (m: PlanMessage) => {
      if (m.type === 'hello') ch.post({ type: 'state', ...stateRef.current, startedAt: startedAt.current });
      else if (m.type === 'next') next();
      else if (m.type === 'prev') prev();
      else if (m.type === 'goto') go(m.index);
    });
    channel.current = ch;
    return () => ch.close();
  }, [id, next, prev, go]);
  useEffect(() => channel.current?.post({ type: 'state', index, total, startedAt: startedAt.current }), [index, total]);

  /** Shift+←/→ always switch lessons; a clicker's PageUp/PageDown do too unless the lesson used the key itself. */
  const onKey = useCallback(
    (m: BridgeMessage) => {
      const forward = (m.shift && m.key === 'ArrowRight') || (!m.handled && m.key === 'PageDown');
      const back = (m.shift && m.key === 'ArrowLeft') || (!m.handled && m.key === 'PageUp');
      if (forward) next();
      else if (back) prev();
      return forward || back;
    },
    [next, prev],
  );

  if (data.error || (data.data && !total)) {
    return (
      <div className="grid min-h-dvh place-items-center bg-black p-6 text-center text-white">
        <div className="space-y-4">
          <p className="text-xl">{data.error ? data.error.message : 'This lesson plan has no lessons to present yet.'}</p>
          <button onClick={exit} className="rounded-xl bg-white/15 px-5 py-3 font-semibold hover:bg-white/25">
            Go back
          </button>
        </div>
      </div>
    );
  }
  if (!current) return <div className="min-h-dvh bg-black" />;

  const navBtn =
    'grid size-12 place-items-center rounded-xl text-white/90 hover:bg-white/15 hover:text-white disabled:pointer-events-none disabled:opacity-30';
  return (
    <Presenter
      lessonKey={current.lessonId}
      src={current.contentUrl}
      title={current.title}
      defaultMode={current.displayMode}
      onExit={exit}
      onKey={onKey}
      notesUrl={`/present/plan/${id}/notes`}
      bottomBar={
        <div className="flex items-center gap-3 bg-gradient-to-t from-black/80 to-transparent px-4 pt-10 pb-4 text-white">
          <button className={navBtn} onClick={prev} disabled={index === 0} aria-label="Previous lesson" title="Previous lesson (Shift+← or PageUp)">
            <ChevronLeft className="size-7" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex items-baseline gap-3">
              <span className="font-bold tabular-nums">
                {index + 1} / {total}
              </span>
              <span className="truncate text-white/85">{current.title}</span>
              {index === total - 1 && <span className="ml-auto shrink-0 text-sm text-white/60">Last lesson</span>}
            </div>
            <div className="flex gap-1.5" role="tablist" aria-label="Lessons in this plan">
              {items.map((it, i) => (
                <button
                  key={it.itemId}
                  role="tab"
                  aria-selected={i === index}
                  aria-label={`${i + 1}. ${it.title}`}
                  title={`${i + 1}. ${it.title}`}
                  onClick={() => go(i)}
                  className={`h-2 flex-1 rounded-full transition-colors ${i === index ? 'bg-white' : i < index ? 'bg-white/60 hover:bg-white/80' : 'bg-white/25 hover:bg-white/45'}`}
                />
              ))}
            </div>
          </div>
          <button className={navBtn} onClick={next} disabled={index === total - 1} aria-label="Next lesson" title="Next lesson (Shift+→ or PageDown)">
            <ChevronRight className="size-7" />
          </button>
        </div>
      }
    />
  );
}
