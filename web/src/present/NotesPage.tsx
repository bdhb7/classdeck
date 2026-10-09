import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { usePresentPlaylist } from '../api/hooks';
import { Alert, Button, Spinner } from '../components/ui';
import { openPlanChannel } from './planChannel';

/**
 * Presenter notes in their own window. Drag it to the laptop screen (with the TV as an extended display)
 * so notes never show in front of the class. Follows and controls the presentation in the other window.
 */
export function NotesPage() {
  const { id = '' } = useParams();
  const data = usePresentPlaylist(id);
  const [index, setIndex] = useState(0);
  const [connected, setConnected] = useState(false);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const channel = useRef<ReturnType<typeof openPlanChannel> | null>(null);

  useEffect(() => {
    const ch = openPlanChannel(id, (m) => {
      if (m.type === 'state') {
        setIndex(m.index);
        setStartedAt(m.startedAt);
        setConnected(true);
      }
    });
    channel.current = ch;
    ch.post({ type: 'hello' });
    return () => ch.close();
  }, [id]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const items = data.data?.items ?? [];
  const send = (m: { type: 'next' } | { type: 'prev' } | { type: 'goto'; index: number }) => {
    if (connected) channel.current?.post(m);
    else setIndex((i) => Math.min(items.length - 1, Math.max(0, m.type === 'next' ? i + 1 : m.type === 'prev' ? i - 1 : m.index)));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') send({ type: 'next' });
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') send({ type: 'prev' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (data.data) document.title = `Notes · ${data.data.title}`;
  }, [data.data]);

  if (data.isLoading) return <Spinner />;
  if (data.error) return <div className="p-6"><Alert>{data.error.message}</Alert></div>;
  const cur = items[index];
  const nextItem = items[index + 1];
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  const mmss = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <header className="flex flex-wrap items-center gap-4 border-b border-border bg-surface px-5 py-3">
        <h1 className="min-w-0 flex-1 truncate text-lg font-bold">{data.data?.title}</h1>
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${connected ? 'bg-ok/10 text-ok' : 'bg-warn-soft text-warn-text'}`}>
          {connected ? 'Following the presentation' : 'Presentation not open'}
        </span>
        <span className="flex items-center gap-1.5 font-semibold tabular-nums" title="Time since the presentation started">
          <Clock className="size-4.5 text-muted" /> {connected ? mmss : '–'}
        </span>
        <span className="font-semibold text-muted tabular-nums">{new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      </header>

      <div className="grid flex-1 gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <main className="flex min-h-0 flex-col gap-5">
          <div className="flex items-center gap-3">
            <Button size="lg" variant="secondary" onClick={() => send({ type: 'prev' })} disabled={index === 0} aria-label="Previous lesson">
              <ChevronLeft className="size-6" />
            </Button>
            <div className="min-w-0 flex-1 text-center">
              <p className="text-sm font-semibold text-muted">
                Lesson {index + 1} of {items.length}
              </p>
              <h2 className="truncate text-2xl font-bold">{cur?.title}</h2>
            </div>
            <Button size="lg" onClick={() => send({ type: 'next' })} disabled={index >= items.length - 1} aria-label="Next lesson">
              <ChevronRight className="size-6" />
            </Button>
          </div>
          <section className="flex-1 rounded-2xl border border-border bg-surface p-6">
            {cur?.note ? (
              <p className="text-2xl leading-relaxed whitespace-pre-wrap">{cur.note}</p>
            ) : (
              <p className="text-lg text-muted">No notes for this lesson.</p>
            )}
          </section>
          {nextItem && (
            <section className="rounded-2xl border border-dashed border-border p-4">
              <p className="text-sm font-semibold text-muted">Up next</p>
              <p className="font-semibold">{nextItem.title}</p>
              {nextItem.note && <p className="mt-1 line-clamp-2 text-muted">{nextItem.note}</p>}
            </section>
          )}
          {!connected && (
            <p className="text-sm text-muted">Start presenting from the lesson plan page and this window will follow along. You can keep it on the laptop screen while the TV shows the lessons.</p>
          )}
        </main>
        <aside>
          <ol className="space-y-1">
            {items.map((it, i) => (
              <li key={it.itemId}>
                <button
                  type="button"
                  onClick={() => send({ type: 'goto', index: i })}
                  aria-current={i === index}
                  className={`flex w-full gap-2 rounded-xl px-3 py-2 text-left ${i === index ? 'bg-brand-soft font-semibold text-brand-text' : 'hover:bg-surface-2'}`}
                >
                  <span className="w-6 shrink-0 text-right tabular-nums text-muted">{i + 1}.</span>
                  <span className="min-w-0 truncate">{it.title}</span>
                </button>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}
