import { useState } from 'react';
import { useParams } from 'react-router';
import { Maximize, MonitorPlay } from 'lucide-react';
import { usePublicView } from '../api/hooks';
import { PlaylistPresenter, PresentMessage } from './PlanPresentPage';

/**
 * What someone opening a public link sees — no account needed. A start screen first, because
 * full screen can only be requested from a click.
 */
export function PublicPage() {
  const { token = '' } = useParams();
  const view = usePublicView(token);
  const [presenting, setPresenting] = useState(false);

  if (view.error) return <PresentMessage text={view.error.message} />;
  if (!view.data) return <div className="min-h-dvh bg-black" />;
  const v = view.data;
  if (!v.items.length) return <PresentMessage text="There is nothing to present here right now." />;

  if (presenting) {
    return (
      <PlaylistPresenter
        items={v.items}
        onExit={() => {
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          setPresenting(false);
        }}
      />
    );
  }

  const start = () => {
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
    setPresenting(true);
  };
  return (
    <div className="grid min-h-dvh place-items-center bg-[#1c1119] p-6 text-center text-white">
      <div className="max-w-xl space-y-6">
        <p className="flex items-center justify-center gap-2 text-sm font-semibold text-white/60">
          <img src="/favicon.svg" alt="" className="size-6" /> ClassDeck
        </p>
        <h1 className="text-3xl font-bold sm:text-4xl">{v.title}</h1>
        <p className="text-white/70">
          {v.kind === 'playlist' ? `${v.items.length} lesson${v.items.length === 1 ? '' : 's'} · use Shift+→ or a clicker to go to the next one` : 'Interactive lesson'}
        </p>
        <button
          type="button"
          autoFocus
          onClick={start}
          className="inline-flex items-center gap-3 rounded-2xl bg-white px-8 py-5 text-xl font-bold text-black shadow-xl hover:bg-white/90"
        >
          <MonitorPlay className="size-7" /> Start
        </button>
        <p className="flex items-center justify-center gap-1.5 text-sm text-white/50">
          <Maximize className="size-4" /> Opens full screen · press Esc to leave
        </p>
        {v.expiresAt && <p className="text-xs text-white/40">This link works until {new Date(v.expiresAt).toLocaleString()}.</p>}
      </div>
    </div>
  );
}
