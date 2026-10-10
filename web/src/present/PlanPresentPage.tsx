import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ViewInfo } from '../api/client';
import { usePresentPlaylist } from '../api/hooks';
import type { BridgeMessage } from '../components/LessonFrame';
import { Presenter } from './PresentPage';
import { openPlanChannel, type PlanMessage } from './planChannel';

export function PlanPresentPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const data = usePresentPlaylist(id);

  const exit = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (location.key !== 'default') navigate(-1);
    else navigate(`/plans/${id}`, { replace: true });
  }, [navigate, location.key, id]);

  if (data.error || (data.data && !data.data.items.length)) {
    return <PresentMessage text={data.error ? data.error.message : 'This lesson plan has no lessons to present yet.'} onBack={exit} />;
  }
  if (!data.data) return <div className="min-h-dvh bg-black" />;
  return (
    <PlaylistPresenter
      items={data.data.items}
      startIndex={Math.max(0, Number(new URLSearchParams(location.search).get('i')) || 0)}
      onExit={exit}
      planId={id}
    />
  );
}

export function PresentMessage({ text, onBack, backLabel = 'Go back' }: { text: string; onBack?: () => void; backLabel?: string }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-black p-6 text-center text-white">
      <div className="space-y-4">
        <p className="text-xl">{text}</p>
        {onBack && (
          <button onClick={onBack} className="rounded-xl bg-white/15 px-5 py-3 font-semibold hover:bg-white/25">
            {backLabel}
          </button>
        )}
      </div>
    </div>
  );
}

type Slide = ViewInfo & { itemId: string; lessonId: string };

/**
 * Presents lessons one after another. With `planId` it also syncs with the presenter-notes window
 * and keeps ?i= in the URL; without it (public links) it is self-contained.
 */
export function PlaylistPresenter({ items, startIndex = 0, onExit, planId }: { items: Slide[]; startIndex?: number; onExit: () => void; planId?: string }) {
  const total = items.length;
  const [index, setIndex] = useState(() => Math.min(startIndex, Math.max(0, total - 1)));
  const startedAt = useRef(Date.now());
  const current = items[Math.min(index, total - 1)];

  const go = useCallback((i: number) => setIndex(Math.min(total - 1, Math.max(0, i))), [total]);
  const next = useCallback(() => setIndex((i) => Math.min(total - 1, i + 1)), [total]);
  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  // Keep ?i= in the URL so a reload resumes at the same lesson.
  useEffect(() => {
    if (!planId) return;
    const url = new URL(window.location.href);
    url.searchParams.set('i', String(index));
    window.history.replaceState(window.history.state, '', url);
  }, [index, planId]);

  // Presenter-notes window sync.
  const channel = useRef<ReturnType<typeof openPlanChannel> | null>(null);
  const stateRef = useRef({ index, total });
  stateRef.current = { index, total };
  useEffect(() => {
    if (!planId) return;
    const ch = openPlanChannel(planId, (m: PlanMessage) => {
      if (m.type === 'hello') ch.post({ type: 'state', ...stateRef.current, startedAt: startedAt.current });
      else if (m.type === 'next') next();
      else if (m.type === 'prev') prev();
      else if (m.type === 'goto') go(m.index);
    });
    channel.current = ch;
    return () => ch.close();
  }, [planId, next, prev, go]);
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

  const navBtn =
    'grid size-8 place-items-center rounded-lg text-white/90 hover:bg-white/15 hover:text-white disabled:pointer-events-none disabled:opacity-30';
  return (
    <Presenter
      lessonKey={current.lessonId}
      src={current.contentUrl}
      title={current.title}
      defaultMode={current.displayMode}
      onExit={onExit}
      onKey={total > 1 ? onKey : undefined}
      notesUrl={planId ? `/present/plan/${planId}/notes` : undefined}
      bottomBar={
        total > 1 ? (
          <div className="bg-gradient-to-t from-black/80 to-transparent px-3 pt-4 pb-2 text-white">
            {/* data-bar-row: the part that reveals the bar on hover (not the fade above it). */}
            <div data-bar-row className="flex items-center gap-2">
            <button className={navBtn} onClick={prev} disabled={index === 0} aria-label="Previous lesson" title="Previous lesson (Shift+← or PageUp)">
              <ChevronLeft className="size-5" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-baseline gap-2 text-sm">
                <span className="font-bold tabular-nums">
                  {index + 1} / {total}
                </span>
                <span className="truncate text-white/85">{current.title}</span>
                {index === total - 1 && <span className="ml-auto shrink-0 text-sm text-white/60">Last lesson</span>}
              </div>
              <div className="flex gap-1.5" role="tablist" aria-label="Lessons">
                {items.map((it, i) => (
                  <button
                    key={it.itemId}
                    role="tab"
                    aria-selected={i === index}
                    aria-label={`${i + 1}. ${it.title}`}
                    title={`${i + 1}. ${it.title}`}
                    onClick={() => go(i)}
                    className={`h-1.5 flex-1 rounded-full transition-colors ${i === index ? 'bg-white' : i < index ? 'bg-white/60 hover:bg-white/80' : 'bg-white/25 hover:bg-white/45'}`}
                  />
                ))}
              </div>
            </div>
            <button className={navBtn} onClick={next} disabled={index === total - 1} aria-label="Next lesson" title="Next lesson (Shift+→ or PageDown)">
              <ChevronRight className="size-5" />
            </button>
            </div>
          </div>
        ) : undefined
      }
    />
  );
}
