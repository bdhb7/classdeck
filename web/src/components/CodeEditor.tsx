import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { html } from '@codemirror/lang-html';
import { oneDark } from '@codemirror/theme-one-dark';
import { useMemo } from 'react';
import { useDark } from '../lib/useDark';

// Loaded lazily (see LessonEditor) so the library and presenter don't pay for CodeMirror.
export default function CodeEditor({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const dark = useDark();
  const extensions = useMemo(
    () => [
      html({ matchClosingTags: true, autoCloseTags: true }),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': label }),
      EditorView.theme({
        '&': { height: '100%', fontSize: '0.8125rem' },
        '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', lineHeight: '1.55' },
        // The default placeholder grey is too faint to read comfortably (WCAG contrast).
        '.cm-placeholder': { color: 'var(--color-muted)' },
      }),
    ],
    [label],
  );
  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      extensions={extensions}
      theme={dark ? oneDark : 'light'}
      height="100%"
      className="h-full"
      placeholder="…or paste your lesson's HTML code here (Ctrl+V)"
      basicSetup={{ foldGutter: true, highlightActiveLine: true, autocompletion: true }}
    />
  );
}
