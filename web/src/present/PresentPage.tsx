import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { Maximize, Minimize, Minus, NotebookText, Plus, X } from 'lucide-react';
import { useViewInfo } from '../api/hooks';
import type { DisplayMode } from '../api/client';
import { LessonFrame, type BridgeMessage, type LessonFrameHandle } from '../components/LessonFrame';
import { readPref, writePref } from '../lib/storage';

const IDLE_MS = 3000;
// Toolbars appear only when the pointer touches the spot where the bar sits (like the browser's
// own "exit full screen" button), and on start for a moment so people know they exist.
const HIT_MARGIN_PX = 6;
// Bars appear only when the pointer actually touches the screen edge (lessons often have their own
// buttons near the corners): top bar = top edge of the right quarter, bottom bar = bottom edge.
const TOP_ZONE_WIDTH = 0.25;
const EDGE_PX = 4;
const EDGE_HIDE_MS = 350;
const INTRO_MS = 2000;
const TOUCH_SHOW_MS = 3000;
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

export function PresentPage() {
  const { id = '' } = useParams();
  const view = useViewInfo(id);
  const navigate = useNavigate();
  const location = useLocation();

  const exit = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (location.key !== 'default') navigate(-1);
    else navigate(`/lessons/${id}`, { replace: true });
  }, [navigate, location.key, id]);

  if (view.error) {
    return (
      <div className="grid min-h-dvh place-items-center bg-black p-6 text-center text-white">
        <div className="space-y-4">
          <p className="text-xl">{view.error.message}</p>
          <button onClick={exit} className="rounded-xl bg-white/15 px-5 py-3 font-semibold hover:bg-white/25">
            Go back
          </button>
        </div>
      </div>
    );
  }
  if (!view.data) return <div className="min-h-dvh bg-black" />;
  return <Presenter lessonKey={id} src={view.data.contentUrl} title={view.data.title} defaultMode={view.data.displayMode} onExit={exit} />;
}

export function Presenter({
  lessonKey,
  src,
  title,
  defaultMode,
  onExit,
  onKey,
  extraControls,
  bottomBar,
  notesUrl,
}: {
  /** Identifies the lesson for remembered display mode/zoom. Changing it (with src) switches lessons in place. */
  lessonKey: string;
  src: string;
  title: string;
  defaultMode: DisplayMode;
  onExit: () => void;
  /** Gets keys the lesson did not handle (used by playlists for next/prev). Return true if consumed. */
  onKey?: (m: BridgeMessage) => boolean;
  extraControls?: React.ReactNode;
  /** Shown at the bottom, hidden together with the toolbar. */
  bottomBar?: React.ReactNode;
  /** When set, the toolbar offers a presenter-notes window at this URL. */
  notesUrl?: string;
}) {
  const frame = useRef<LessonFrameHandle>(null);
  // Mode/zoom are remembered per lesson; deriving from lessonKey keeps them right when the lesson changes in place.
  const [modeState, setModeState] = useState<{ key: string; mode: DisplayMode } | null>(null);
  const [zoomState, setZoomState] = useState<{ key: string; zoom: number } | null>(null);
  const mode = modeState?.key === lessonKey ? modeState.mode : readPref<DisplayMode>(`mode.${lessonKey}`, defaultMode);
  const zoom = zoomState?.key === lessonKey ? zoomState.zoom : readPref<number>(`zoom.${lessonKey}`, 1);
  const setMode = (m: DisplayMode) => {
    writePref(`mode.${lessonKey}`, m);
    setModeState({ key: lessonKey, mode: m });
  };
  const setZoom = (z: number) => {
    writePref(`zoom.${lessonKey}`, z);
    setZoomState({ key: lessonKey, zoom: z });
  };
  const [idle, setIdle] = useState(false);
  const [isFs, setIsFs] = useState(() => Boolean(document.fullscreenElement));
  const [askFs, setAskFs] = useState(() => !document.fullscreenElement && Boolean(document.fullscreenEnabled));
  const wasFs = useRef(Boolean(document.fullscreenElement));
  // Opening another window makes Chrome leave fullscreen; that must not end the presentation.
  const leavingForWindow = useRef(false);
  const idleTimer = useRef<number | undefined>(undefined);
  const [showTop, setShowTop] = useState(true);
  const [showBottom, setShowBottom] = useState(true);
  const hideTimers = useRef<{ top?: number; bottom?: number }>({});
  const topBar = useRef<HTMLDivElement>(null);
  const bottomBar_ = useRef<HTMLDivElement>(null);
  const shown = useRef({ top: true, bottom: true });
  shown.current = { top: showTop, bottom: showBottom };

  /** Is the point on the bar itself (the bars keep their layout while invisible)? */
  const onBar = (el: HTMLElement | null | undefined, x: number, y: number) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return x >= r.left - HIT_MARGIN_PX && x <= r.right + HIT_MARGIN_PX && y >= r.top - HIT_MARGIN_PX && y <= r.bottom + HIT_MARGIN_PX;
  };

  /** Shows a toolbar while the pointer is on it; hides it shortly after the pointer leaves. */
  const pointerAt = useCallback((x: number, y: number) => {
    // A bar appears when the pointer reaches its edge zone, and stays while the pointer is on it.
    const zones = {
      top: (x >= window.innerWidth * (1 - TOP_ZONE_WIDTH) && y <= EDGE_PX) || (shown.current.top && onBar(topBar.current, x, y)),
      bottom: y >= window.innerHeight - 1 - EDGE_PX || (shown.current.bottom && onBar(bottomBar_.current?.querySelector<HTMLElement>('[data-bar-row]'), x, y)),
    } as const;
    for (const edge of ['top', 'bottom'] as const) {
      const set = edge === 'top' ? setShowTop : setShowBottom;
      if (zones[edge]) {
        window.clearTimeout(hideTimers.current[edge]);
        hideTimers.current[edge] = undefined;
        set(true);
      } else if (hideTimers.current[edge] === undefined) {
        hideTimers.current[edge] = window.setTimeout(() => {
          set(false);
          hideTimers.current[edge] = undefined;
        }, EDGE_HIDE_MS);
      }
    }
  }, []);
  /** Touch screens have no hover: a tap shows both bars for a few seconds. */
  const showBriefly = useCallback((ms: number) => {
    setShowTop(true);
    setShowBottom(true);
    for (const edge of ['top', 'bottom'] as const) {
      window.clearTimeout(hideTimers.current[edge]);
      hideTimers.current[edge] = window.setTimeout(() => {
        (edge === 'top' ? setShowTop : setShowBottom)(false);
        hideTimers.current[edge] = undefined;
      }, ms);
    }
  }, []);
  useEffect(() => {
    showBriefly(INTRO_MS);
    const onMove = (e: MouseEvent) => pointerAt(e.clientX, e.clientY);
    const onDown = (e: PointerEvent) => (e.pointerType === 'touch' ? showBriefly(TOUCH_SHOW_MS) : pointerAt(e.clientX, e.clientY));
    window.addEventListener('mousemove', onMove);
    window.addEventListener('pointerdown', onDown);
    const timers = hideTimers.current;
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.clearTimeout(timers.top);
      window.clearTimeout(timers.bottom);
    };
  }, [pointerAt, showBriefly]);

  // --- auto-hide toolbar and cursor ---
  const wake = useCallback(() => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setIdle(true), IDLE_MS);
  }, []);
  useEffect(() => {
    wake();
    window.addEventListener('mousemove', wake);
    window.addEventListener('pointerdown', wake);
    return () => {
      window.removeEventListener('mousemove', wake);
      window.removeEventListener('pointerdown', wake);
      window.clearTimeout(idleTimer.current);
    };
  }, [wake]);
  useEffect(() => frame.current?.post({ type: 'cursor', hidden: idle }), [idle]);

  // --- fullscreen: leaving fullscreen (Esc) ends the presentation ---
  useEffect(() => {
    const onChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFs(fs);
      if (fs) {
        wasFs.current = true;
        setAskFs(false);
      } else if (leavingForWindow.current) {
        leavingForWindow.current = false;
        setAskFs(true); // offer to go back to full screen
      } else if (wasFs.current) {
        onExit();
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [onExit]);

  const toggleFs = () => {
    if (document.fullscreenElement) {
      wasFs.current = false; // leaving via the button keeps the presentation open in a window
      document.exitFullscreen().catch(() => {});
    } else {
      document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    }
    frame.current?.focus();
  };

  const openNotes = () => {
    if (!notesUrl) return;
    if (document.fullscreenElement) {
      leavingForWindow.current = true;
      setTimeout(() => (leavingForWindow.current = false), 3000);
    }
    window.open(notesUrl, 'classdeck-notes', 'popup,width=960,height=720');
  };

  // --- keep the screen awake (TVs and laptops dim otherwise) ---
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let disposed = false;
    const acquire = async () => {
      try {
        if (document.visibilityState === 'visible' && 'wakeLock' in navigator) {
          lock = await navigator.wakeLock.request('screen');
          if (disposed) lock.release().catch(() => {});
        }
      } catch {
        /* not supported or denied: nothing else to do */
      }
    };
    acquire();
    const onVis = () => document.visibilityState === 'visible' && acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVis);
      lock?.release().catch(() => {});
    };
  }, []);

  // --- keyboard ---
  const zoomBy = (dir: 1 | -1) => {
    const i = ZOOM_STEPS.findIndex((s) => s >= zoom - 0.001);
    setZoom(ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, (i < 0 ? ZOOM_STEPS.length - 1 : i) + dir))]);
  };

  const handleKey = (m: BridgeMessage) => {
    // onKey sees every key (with `handled`) so shortcuts like Shift+→ work even in lessons that use arrows.
    if (onKey?.(m)) return;
    if (m.handled) return;
    if (m.key === 'Escape') onExit();
  };

  // Keys pressed while focus is on the presenter itself (e.g. after clicking the toolbar).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('[data-toolbar]') && (e.key === ' ' || e.key === 'Enter')) return;
      const m: BridgeMessage = { __classdeck: 1, type: 'key', key: e.key, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, handled: false };
      if (e.key === 'Escape' || onKey?.(m)) {
        e.preventDefault();
        if (e.key === 'Escape') onExit();
        return;
      }
      // Anything else belongs to the lesson: hand focus back so the next press reaches it.
      frame.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onExit, onKey]);

  const onMessage = (m: BridgeMessage) => {
    if (m.type === 'ready') frame.current?.focus();
    else if (m.type === 'activity') {
      wake();
      if (m.touch) showBriefly(TOUCH_SHOW_MS);
      else if (typeof m.x === 'number' && typeof m.y === 'number') {
        // Lesson coordinates → screen coordinates (the iframe may be scaled for Fit/Fill/zoom).
        const el = frame.current?.iframe;
        if (el && el.offsetHeight && el.offsetWidth) {
          const r = el.getBoundingClientRect();
          pointerAt(r.left + m.x * (r.width / el.offsetWidth), r.top + m.y * (r.height / el.offsetHeight));
        }
      }
    }
    else if (m.type === 'key') handleKey(m);
  };

  const tb = 'grid size-11 place-items-center rounded-xl text-white/90 hover:bg-white/15 hover:text-white';
  return (
    <div className={`fixed inset-0 bg-black ${idle ? 'cursor-none' : ''}`}>
      <LessonFrame key={src} ref={frame} src={src} title={title} mode={mode} zoom={zoom} onMessage={onMessage} className="size-full" />

      <div
        ref={topBar}
        data-toolbar
        onMouseEnter={wake}
        onMouseUp={() => setTimeout(() => frame.current?.focus(), 0)}
        className={`absolute top-3 right-3 flex cursor-auto items-center gap-1 rounded-2xl bg-black/70 p-1.5 shadow-lg backdrop-blur transition-opacity duration-150 focus-within:pointer-events-auto focus-within:opacity-100 ${
          showTop ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        {extraControls}
        <div className="flex rounded-xl bg-white/10 p-0.5" role="radiogroup" aria-label="Display mode">
          {(
            [
              ['responsive', 'Auto'],
              ['fit', 'Fit'],
              ['fill', 'Fill'],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={`h-10 rounded-lg px-3 text-sm font-semibold ${mode === m ? 'bg-white text-black' : 'text-white/85 hover:text-white'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button className={tb} onClick={() => zoomBy(-1)} aria-label="Zoom out" title="Zoom out">
          <Minus className="size-5" />
        </button>
        <button
          className="h-11 min-w-14 rounded-xl px-1 text-sm font-semibold text-white/90 tabular-nums hover:bg-white/15"
          onClick={() => setZoom(1)}
          title="Reset zoom"
          aria-label={`Zoom ${Math.round(zoom * 100)}%, click to reset`}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button className={tb} onClick={() => zoomBy(1)} aria-label="Zoom in" title="Zoom in">
          <Plus className="size-5" />
        </button>
        {notesUrl && (
          <button className={tb} onClick={openNotes} aria-label="Open presenter notes in a new window" title="Presenter notes (new window)">
            <NotebookText className="size-5" />
          </button>
        )}
        {document.fullscreenEnabled && (
          <button className={tb} onClick={toggleFs} aria-label={isFs ? 'Exit full screen' : 'Full screen'} title={isFs ? 'Exit full screen' : 'Full screen'}>
            {isFs ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
          </button>
        )}
        <button className={`${tb} bg-white/10`} onClick={onExit} aria-label="Stop presenting" title="Stop presenting (Esc)">
          <X className="size-5" />
        </button>
      </div>

      {bottomBar && (
        <div
          ref={bottomBar_}
          data-toolbar
          onMouseEnter={wake}
          onMouseUp={() => setTimeout(() => frame.current?.focus(), 0)}
          className={`absolute bottom-3 left-1/2 w-[min(40rem,calc(100%-1.5rem))] -translate-x-1/2 cursor-auto transition-opacity duration-150 focus-within:pointer-events-auto focus-within:opacity-100 ${
            showBottom ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          {bottomBar}
        </div>
      )}

      {askFs && (
        <div className="absolute inset-0 grid place-items-center bg-black/60 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4 text-white">
            <button
              autoFocus
              onClick={() => {
                document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
                setAskFs(false);
                frame.current?.focus();
              }}
              className="flex items-center gap-3 rounded-2xl bg-white px-8 py-5 text-xl font-bold text-black shadow-xl hover:bg-white/90"
            >
              <Maximize className="size-7" /> Start full screen
            </button>
            <button
              onClick={() => {
                setAskFs(false);
                frame.current?.focus();
              }}
              className="rounded-lg px-3 py-2 font-semibold text-white/80 hover:text-white"
            >
              Stay in this window
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
