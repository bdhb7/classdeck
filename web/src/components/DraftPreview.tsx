import { useEffect, useRef, useState } from 'react';
import { MonitorSmartphone, RefreshCw } from 'lucide-react';
import { useConfig } from '../api/hooks';
import { LessonFrame, type BridgeMessage, type LessonFrameHandle } from './LessonFrame';
import { Segmented } from './ui';

export type Device = 'tv' | 'projector' | 'mobile';
export const DEVICES: Record<Device, { label: string; w: number; h: number }> = {
  tv: { label: 'TV 16:9', w: 1920, h: 1080 },
  projector: { label: '4:3', w: 1024, h: 768 },
  mobile: { label: 'Mobile', w: 390, h: 844 },
};

/**
 * Live preview of unsaved HTML. The code is posted into a fresh sandboxed page on the content
 * origin each time, so it gets exactly the same isolation as a saved lesson.
 */
/** Lets a draft of a multi-file lesson load its saved images/css/js. */
function withBase(html: string, baseUrl: string) {
  const tag = `<base href="${baseUrl.replace(/"/g, '&quot;')}">`;
  const m = /<head(\s[^>]*)?>/i.exec(html);
  return m ? html.slice(0, m.index + m[0].length) + tag + html.slice(m.index + m[0].length) : tag + html;
}

export function DraftPreview({ html, baseUrl, delay = 600 }: { html: string; baseUrl?: string | null; delay?: number }) {
  const { data: cfg } = useConfig();
  const [rendered, setRendered] = useState(html);
  const [generation, setGeneration] = useState(0);
  const [device, setDevice] = useState<Device>('tv');
  const frame = useRef<LessonFrameHandle>(null);
  const renderedRef = useRef(rendered);
  renderedRef.current = rendered;

  useEffect(() => {
    if (html === rendered) return;
    const t = setTimeout(() => {
      setRendered(html);
      setGeneration((g) => g + 1);
    }, delay);
    return () => clearTimeout(t);
  }, [html, rendered, delay]);

  const onMessage = (m: BridgeMessage) => {
    if (m.type === 'preview-ready') {
      const h = renderedRef.current;
      frame.current?.post({ type: 'render', html: baseUrl ? withBase(h, baseUrl) : h });
    }
  };

  const d = DEVICES[device];
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-muted">
          <MonitorSmartphone className="size-4.5" /> Preview
        </span>
        <Segmented
          label="Preview size"
          value={device}
          onChange={setDevice}
          options={(Object.keys(DEVICES) as Device[]).map((k) => ({ value: k, label: DEVICES[k].label }))}
        />
        <button
          type="button"
          onClick={() => {
            setRendered(html);
            setGeneration((g) => g + 1);
          }}
          className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-muted hover:bg-surface-2 hover:text-text"
          title="Reload the preview"
        >
          <RefreshCw className="size-4" /> Refresh
        </button>
      </div>
      <div className="grid min-h-0 flex-1 place-items-center rounded-2xl bg-surface-2 p-3">
        <div className="w-full max-h-full" style={{ aspectRatio: `${d.w} / ${d.h}`, maxWidth: device === 'mobile' ? 320 : undefined }}>
          {cfg && html.trim() ? (
            <LessonFrame
              key={`${generation}-${device}`}
              ref={frame}
              src={`${cfg.contentOrigin}/_cd/preview`}
              title="Lesson preview"
              mode="fit"
              designWidth={d.w}
              designHeight={d.h}
              onMessage={onMessage}
              className="size-full rounded-lg bg-white shadow-sm ring-1 ring-border"
            />
          ) : (
            <div className="grid size-full place-items-center rounded-lg border-2 border-dashed border-border text-center text-muted">
              Your lesson will appear here
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
