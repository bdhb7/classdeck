import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { useLesson, useRestoreVersion, useVersions, useVersionView } from '../api/hooks';
import { LessonFrame } from '../components/LessonFrame';
import { Alert, Button, Spinner } from '../components/ui';
import { formatBytes, timeAgo } from '../lib/format';

export function HistoryPage() {
  const { id = '' } = useParams();
  const lesson = useLesson(id);
  const versions = useVersions(id);
  const restore = useRestoreVersion(id);
  const [selected, setSelected] = useState<string>();
  const list = versions.data?.versions ?? [];
  const current = list.find((v) => v.id === selected) ?? list[0];
  const view = useVersionView(id, current?.id);
  const [restoredN, setRestoredN] = useState<number | null>(null);

  if (lesson.isLoading || versions.isLoading) return <Spinner />;
  if (lesson.error || versions.error) return <Alert>{(lesson.error ?? versions.error)!.message}</Alert>;
  const l = lesson.data!.lesson;

  return (
    <div className="space-y-5">
      <Link to={`/lessons/${id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text">
        <ArrowLeft className="size-4" /> {l.title}
      </Link>
      <div>
        <h1 className="text-2xl font-bold sm:text-3xl">Version history</h1>
        <p className="mt-1 text-muted">Every save creates a version. The last {versions.data!.keep} are kept.</p>
      </div>
      {restoredN !== null && <Alert kind="info">Version {restoredN} is now the current version. (Your previous version is still in the list.)</Alert>}
      {restore.error && <Alert>{restore.error.message}</Alert>}

      <div className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <ol className="space-y-1.5" aria-label="Versions">
          {list.map((v) => {
            const active = v.id === current?.id;
            return (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => setSelected(v.id)}
                  aria-current={active}
                  className={`w-full rounded-xl border px-4 py-3 text-left transition-colors ${
                    active ? 'border-brand bg-brand-soft' : 'border-border bg-surface hover:bg-surface-2'
                  }`}
                >
                  <span className="flex items-center gap-2 font-semibold">
                    Version {v.n}
                    {v.isCurrent && <span className="rounded-full bg-ok/15 px-2 py-0.5 text-xs font-bold text-ok">Current</span>}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted">
                    {timeAgo(v.createdAt)}
                    {v.author && ` · ${v.author}`} · {formatBytes(v.size)}
                    {v.fileCount > 1 && ` · ${v.fileCount} files`}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        <div className="space-y-3">
          {current && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">
                Version {current.n} · {new Date(current.createdAt).toLocaleString()}
              </span>
              {!current.isCurrent && (
                <Button
                  className="ml-auto"
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(current.id, { onSuccess: () => (setRestoredN(current.n), setSelected(undefined)) })}
                >
                  <RotateCcw className="size-4.5" /> Restore this version
                </Button>
              )}
            </div>
          )}
          <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black ring-1 ring-border">
            {view.data && <LessonFrame key={current?.id} src={view.data.contentUrl} title={`Version ${current?.n}`} mode={l.displayMode} className="size-full" />}
          </div>
        </div>
      </div>
    </div>
  );
}
