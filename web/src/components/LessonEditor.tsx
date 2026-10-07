import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Save } from 'lucide-react';
import type { DisplayMode } from '../api/client';
import { guessTitle } from '../lib/format';
import { DraftPreview } from './DraftPreview';
import { ExternalWarning } from './ExternalWarning';
import { Alert, Button, Input, Segmented, Textarea } from './ui';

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

export function LessonEditor({
  initial,
  onSave,
  saving,
  error,
  saveLabel = 'Save lesson',
}: {
  initial: EditorValue;
  onSave: (v: EditorValue) => void;
  saving: boolean;
  error?: string;
  saveLabel?: string;
}) {
  const [v, setV] = useState(initial);
  const [titleTouched, setTitleTouched] = useState(Boolean(initial.title));
  const [pasteMsg, setPasteMsg] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  const dirty = v.html !== initial.html || v.title !== initial.title || v.displayMode !== initial.displayMode;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const setHtml = (html: string) =>
    setV((prev) => ({ ...prev, html, title: titleTouched ? prev.title : guessTitle(html) || prev.title }));

  const pasteFromClipboard = async () => {
    setPasteMsg('');
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) return setPasteMsg('Your clipboard is empty. Copy the lesson code first.');
      setHtml(text);
    } catch {
      setPasteMsg('Your browser blocked clipboard access. Click in the code box and press Ctrl+V (⌘+V on Mac).');
      area.current?.focus();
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
        <Button type="submit" size="lg" disabled={!canSave}>
          <Save className="size-5" /> {saving ? 'Saving…' : saveLabel}
        </Button>
      </div>
      {error && <Alert>{error}</Alert>}

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-2">
        <div className="flex min-h-0 flex-col gap-3">
          <Button size="lg" variant="secondary" onClick={pasteFromClipboard} className="h-16 border-2 border-dashed border-brand/40 text-brand-text">
            <ClipboardPaste className="size-6" /> Paste from clipboard
          </Button>
          {pasteMsg && <Alert kind="warn">{pasteMsg}</Alert>}
          <label className="flex min-h-0 flex-1 flex-col">
            <span className="sr-only">Lesson HTML code</span>
            <Textarea
              ref={area}
              value={v.html}
              onChange={(e) => setHtml(e.target.value)}
              spellCheck={false}
              placeholder="…or paste your lesson's HTML code here (Ctrl+V)"
              className="min-h-72 flex-1 resize-none font-mono text-[13px] leading-relaxed"
            />
          </label>
          <ExternalWarning html={v.html} />
        </div>
        <div className="min-h-80 lg:min-h-0">
          <DraftPreview html={v.html} />
        </div>
      </div>
    </form>
  );
}
