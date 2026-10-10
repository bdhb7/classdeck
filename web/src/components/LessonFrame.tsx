import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { DisplayMode } from '../api/client';

/** Lesson code runs here. NEVER add allow-same-origin: it would let lesson JS act as the content origin without a sandbox. */
export const SANDBOX = 'allow-scripts allow-forms allow-popups allow-modals';
export const DESIGN_W = 1920;
export const DESIGN_H = 1080;

export interface BridgeMessage {
  __classdeck: 1;
  type: 'ready' | 'key' | 'activity' | 'preview-ready' | 'capture-result' | 'capture-error';
  key?: string;
  shift?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  handled?: boolean;
  nonce?: string;
  dataUrl?: string;
  /** Pointer position inside the lesson (activity messages). */
  x?: number;
  y?: number;
  touch?: boolean;
}

export interface LessonFrameHandle {
  iframe: HTMLIFrameElement | null;
  post: (msg: Record<string, unknown>) => void;
  focus: () => void;
}

interface Props {
  src: string;
  title: string;
  mode: DisplayMode;
  zoom?: number;
  onMessage?: (msg: BridgeMessage) => void;
  className?: string;
  /** Fixed design size used by "fit"/"fill" (and as the virtual viewport for small previews). */
  designWidth?: number;
  designHeight?: number;
}

/**
 * A sandboxed iframe that renders a lesson at a chosen size and scales it to the container.
 * - responsive: the lesson gets the container's real size (÷ zoom).
 * - fit: the lesson gets 1920×1080 and is scaled to fit inside (letterboxed).
 * - fill: the lesson gets 1920×1080 and is scaled to cover (cropped).
 */
export const LessonFrame = forwardRef<LessonFrameHandle, Props>(function LessonFrame(
  { src, title, mode, zoom = 1, onMessage, className = '', designWidth = DESIGN_W, designHeight = DESIGN_H },
  ref,
) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useImperativeHandle(ref, () => ({
    get iframe() {
      return frame.current;
    },
    post: (msg) => frame.current?.contentWindow?.postMessage({ __classdeck: 1, ...msg }, '*'),
    focus: () => {
      frame.current?.focus();
      frame.current?.contentWindow?.postMessage({ __classdeck: 1, type: 'focus' }, '*');
    },
  }));

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry.contentRect;
      setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      // Only trust messages from *our* iframe; the lesson is untrusted, so the payload is treated as hints only.
      if (e.source !== frame.current?.contentWindow) return;
      const d = e.data as BridgeMessage;
      if (!d || d.__classdeck !== 1 || typeof d.type !== 'string') return;
      onMessageRef.current?.(d);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  let w: number, h: number, scale: number;
  if (mode === 'responsive') {
    scale = zoom;
    w = size.w / scale;
    h = size.h / scale;
  } else {
    const fit = Math.min(size.w / designWidth, size.h / designHeight);
    const fill = Math.max(size.w / designWidth, size.h / designHeight);
    scale = (mode === 'fit' ? fit : fill) * zoom;
    w = designWidth;
    h = designHeight;
  }

  return (
    <div ref={box} className={`relative overflow-hidden ${className}`}>
      {size.w > 0 && (
        <iframe
          ref={frame}
          src={src}
          title={title}
          sandbox={SANDBOX}
          allow="fullscreen; autoplay; clipboard-write"
          referrerPolicy="no-referrer"
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: w,
            height: h,
            border: 0,
            background: '#fff',
            transform: `translate(-50%, -50%) scale(${scale})`,
            transformOrigin: 'center center',
          }}
        />
      )}
    </div>
  );
});
