import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Files, History, Save } from 'lucide-react';
import type { DisplayMode } from '../api/client';
import { discardDraft, saveDraft, useDraft } from '../api/hooks';
import { guessTitle, timeAgo } from '../lib/format';
import { DraftPreview } from './DraftPreview';
import { ExternalWarning } from './ExternalWarning';
import { Alert, Button, Input, Segmented } from './ui';

const CodeEditor = lazy(() => import('./CodeEditor'));

export interface EditorValue {
  title: string;
  html: string;
  displayMode: DisplayMode;
}

export const DISPLAY_MODES: { value: DisplayMode; label: string; title: string }[] = [
  { value: 'responsive', label: 'Auto', title: 'The lesson adapts to the screen (best for most AI-made lessons)' },
  { value: 'fit', label: 'Fit 16:9', title: 'Designed for 1920×1080: scale to fit, keep everything visible' },
  { value: 'fill', label: 'Fill', title: 'Designed for 1920×1080: scale to fill the screen, edges may be cut' },
];

const AUTOSAVE_MS = 1500;
type DraftStatus = { state: 'idle' } | { state: 'saving' } | { state: 'saved'; at: number } | { state: 'error' };

export function LessonEditor({
  draftKey,
  initial,
  baseVersionId = null,
  assetBaseUrl,
  files,
  onSave,
  saving,
  error,
  saveLabel = 'Save lesson',
}: {
  /** 'new' or the lesson id; autosaved drafts are stored under this key. */
  draftKey: string;
  initial: EditorValue;
  baseVersionId?: string | null;
  assetBaseUrl?: string | null;
  files?: string[];
  onSave: (v: EditorValue) => void;
  saving: boolean;
  error?: string;
  saveLabel?: string;
}) {
  const [v, setV] = useState(initial);
  const [titleTouched, setTitleTouched] = useState(Boolean(initial.title));
  const [pasteMsg, setPasteMsg] = useState('');
  const [status, setStatus] = useState<DraftStatus>({ state: 'idle' });
  const draft = useDraft(draftKey);
  // A draft left from an earlier session waits for the teacher to restore or discard it; autosave pauses meanwhile
  // so it can't be overwritten by accident.
  const [draftDecision, setDraftDecision] = useState<'pending' | 'done'>('pending');
  const savedDraftOf = useRef<string>('');
  const dirty = v.html !== initial.html || v.title !== initial.title || v.displayMode !== initial.displayMode;

  const leftover =
    draftDecision === 'pending' && draft.data && (draft.data.html !== initial.html || draft.data.title !== initial.title) ? draft.data : null;
  useEffect(() => {
    if (draft.isFetched && !leftover && draftDecision === 'pending') setDraftDecision('done');
  }, [draft.isFetched, leftover, draftDecision]);

  // Autosave
  useEffect(() => {
    if (draftDecision !== 'done' || !dirty || !v.html.trim()) return;
    const snapshot = JSON.stringify(v);
    if (snapshot === savedDraftOf.current) return;
    const t = setTimeout(async () => {
      setStatus({ state: 'saving' });
      try {
        const r = await saveDraft(draftKey, { ...v, baseVersionId });
        savedDraftOf.current = snapshot;
        setStatus({ state: 'saved', at: r.savedAt });
      } catch {
        setStatus({ state: 'error' });
      }
    }, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [v, dirty, draftDecision, draftKey, baseVersionId]);

  // Warn before closing the tab only if the latest change hasn't reached the server yet.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (JSON.stringify(v) !== savedDraftOf.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, v]);

  const setHtml = (html: string) => setV((prev) => ({ ...prev, html, title: titleTouched ? prev.title : guessTitle(html) || prev.title }));

  const pasteFromClipboard = async () => {
    setPasteMsg('');
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) return setPasteMsg('Your clipboard is empty. Copy the lesson code first.');
      setHtml(text);
    } catch {
      setPasteMsg('Your browser blocked clipboard access. Click in the code box and press Ctrl+V (⌘+V on Mac).');
    }
  };

  const canSave = v.html.trim().length > 0 && v.title.trim().length > 0 && !saving;

  return (
    <form
      className="flex flex-col gap-4 lg:h-[calc(100dvh-8.5rem)]"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) onSave({ ...v, title: v.title.trim() });
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <label className="min-w-60 flex-1">
          <span className="sr-only">Lesson title</span>
          <Input
            placeholder="Lesson title"
            value={v.title}
            maxLength={200}
            onChange={(e) => {
              setTitleTouched(true);
              setV({ ...v, title: e.target.value });
            }}
            className="h-12 text-lg font-semibold"
          />
        </label>
        <Segmented label="Display mode" value={v.displayMode} onChange={(displayMode) => setV({ ...v, displayMode })} options={DISPLAY_MODES} />
        <DraftStatusText status={status} />
        <Button type="submit" size="lg" disabled={!canSave}>
          <Save className="size-5" /> {saving ? 'Saving…' : saveLabel}
        </Button>
      </div>
      {error && <Alert>{error}</Alert>}
      {leftover && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-soft px-4 py-3 text-brand-text" role="status">
          <History className="size-5 shrink-0" />
          <span className="flex-1 font-medium">You have unsaved changes from {timeAgo(leftover.updatedAt)}.</span>
          <Button
            size="sm"
            onClick={() => {
              setV({ title: leftover.title || v.title, html: leftover.html, displayMode: leftover.displayMode });
              setTitleTouched(true);
              savedDraftOf.current = JSON.stringify({ title: leftover.title || v.title, html: leftover.html, displayMode: leftover.displayMode });
              setDraftDecision('done');
            }}
          >
            Restore them
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              discardDraft(draftKey).catch(() => {});
              setDraftDecision('done');
            }}
          >
            Discard
          </Button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-2">
        <div className="flex min-h-0 flex-col gap-3">
          <Button size="lg" variant="secondary" onClick={pasteFromClipboard} className="h-16 shrink-0 border-2 border-dashed border-brand/40 text-brand-text">
            <ClipboardPaste className="size-6" /> Paste from clipboard
          </Button>
          {pasteMsg && <Alert kind="warn">{pasteMsg}</Alert>}
          {files && files.length > 1 && (
            <p className="flex items-start gap-2 text-sm text-muted">
              <Files className="mt-0.5 size-4 shrink-0" />
              This lesson has {files.length} files. You are editing the main page; images and other files stay as they are.
            </p>
          )}
          <div className="min-h-72 flex-1 overflow-hidden rounded-xl border border-border bg-surface">
            <Suspense fallback={<div className="p-4 text-sm text-muted">Loading editor…</div>}>
              <CodeEditor value={v.html} onChange={setHtml} label="Lesson HTML code" />
            </Suspense>
          </div>
          <ExternalWarning html={v.html} />
        </div>
        <div className="min-h-80 lg:min-h-0">
          <DraftPreview html={v.html} baseUrl={assetBaseUrl} />
        </div>
      </div>
    </form>
  );
}

function DraftStatusText({ status }: { status: DraftStatus }) {
  const text =
    status.state === 'saving'
      ? 'Saving draft…'
      : status.state === 'saved'
        ? `Draft saved ${new Date(status.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : status.state === 'error'
          ? 'Draft not saved (offline?)'
          : '';
  return (
    <span className={`min-w-32 text-sm ${status.state === 'error' ? 'text-danger' : 'text-muted'}`} aria-live="polite">
      {text}
    </span>
  );
}
