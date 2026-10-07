import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ArrowLeft, FileUp, History, ImagePlus, MonitorPlay, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import {
  useCoverActions,
  useDeleteLesson,
  useLesson,
  useLessonSource,
  useSaveLesson,
  useUploadLesson,
  useViewInfo,
} from '../api/hooks';
import type { LessonInfo } from '../api/client';
import { LessonEditor, DISPLAY_MODES } from '../components/LessonEditor';
import { LessonFrame, type BridgeMessage, type LessonFrameHandle } from '../components/LessonFrame';
import { Alert, Button, ButtonLink, Segmented, Spinner } from '../components/ui';
import { timeAgo, formatBytes, coverGradient } from '../lib/format';
import { startPresenting } from '../present/start';

const CAPTURE_DELAY_MS = 1800;

export function LessonDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const skipped = (location.state as { skipped?: string[] } | null)?.skipped;
  const lesson = useLesson(id);
  const view = useViewInfo(id);
  const save = useSaveLesson(id);
  const del = useDeleteLesson();
  const replace = useUploadLesson(id);
  const cover = useCoverActions(id);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [replaced, setReplaced] = useState<string[] | null>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const frame = useRef<LessonFrameHandle>(null);
  const capture = useRef<{ nonce: string; versionId: string } | null>(null);

  if (lesson.isLoading) return <Spinner />;
  if (lesson.error) return <Alert>{lesson.error.message}</Alert>;
  const info = lesson.data!;
  const l = info.lesson;

  // Automatic cover: once the preview has rendered, ask the lesson page (via the bridge) for a snapshot.
  const onMessage = (m: BridgeMessage) => {
    const versionId = view.data?.versionId;
    if (!versionId) return;
    if (m.type === 'ready' && info.coverNeedsCapture && info.canEdit && capture.current?.versionId !== versionId) {
      const nonce = Math.random().toString(36).slice(2);
      capture.current = { nonce, versionId };
      setTimeout(() => frame.current?.post({ type: 'capture', nonce, width: 640 }), CAPTURE_DELAY_MS);
    } else if (m.type === 'capture-result' && capture.current && m.nonce === capture.current.nonce && m.dataUrl) {
      cover.auto.mutate({ versionId: capture.current.versionId, dataUrl: m.dataUrl });
    }
  };

  return (
    <div className="space-y-5">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text">
        <ArrowLeft className="size-4" /> My Library
      </Link>
      {skipped && skipped.length > 0 && <SkippedNotice files={skipped} />}
      {replaced && (replaced.length > 0 ? <SkippedNotice files={replaced} /> : <Alert kind="info">New version uploaded.</Alert>)}

      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold break-words sm:text-3xl">{l.title}</h1>
          <p className="mt-1 text-muted">
            Edited {timeAgo(l.updatedAt)} · {formatBytes(l.size)}
            {info.fileCount > 1 && ` · ${info.fileCount} files`}
          </p>
          {l.description && <p className="mt-3 max-w-3xl whitespace-pre-line">{l.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={() => startPresenting(navigate, `/present/${id}`)}>
            <MonitorPlay className="size-5" /> Present
          </Button>
          {info.canEdit && (
            <ButtonLink to={`/lessons/${id}/edit`} size="lg" variant="secondary">
              <Pencil className="size-5" /> Edit
            </ButtonLink>
          )}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-muted">Display on screen:</span>
            <Segmented label="Display mode" value={l.displayMode} onChange={(displayMode) => save.mutate({ displayMode })} options={DISPLAY_MODES} />
          </div>
          <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-sm ring-1 ring-border">
            {view.data && (
              <LessonFrame ref={frame} src={view.data.contentUrl} title={l.title} mode={l.displayMode} onMessage={onMessage} className="size-full" />
            )}
          </div>
        </div>

        {info.canEdit && (
          <aside className="space-y-5">
            <CoverPanel info={info} actions={cover} />
            <section className="space-y-2">
              <h2 className="text-sm font-semibold text-muted">Content</h2>
              <ButtonLink to={`/lessons/${id}/history`} variant="secondary" className="w-full justify-start">
                <History className="size-4.5" /> Version history
              </ButtonLink>
              <Button variant="secondary" className="w-full justify-start" onClick={() => replaceInput.current?.click()} disabled={replace.isPending}>
                <FileUp className="size-4.5" /> {replace.isPending ? 'Uploading…' : 'Upload new version'}
              </Button>
              <input
                ref={replaceInput}
                type="file"
                accept=".html,.htm,.zip"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) replace.mutate(f, { onSuccess: (r) => setReplaced(r.skipped) });
                }}
              />
              {replace.error && <Alert>{replace.error.message}</Alert>}
              <p className="text-xs text-muted">An .html file, or a .zip with index.html and its images, sounds and scripts.</p>
            </section>
          </aside>
        )}
      </div>

      {info.isOwner && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
          {!confirmDelete ? (
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="size-4.5" /> Delete lesson
            </Button>
          ) : (
            <>
              <span className="font-semibold">Delete “{l.title}”?</span>
              <Button variant="danger" onClick={() => del.mutate(id, { onSuccess: () => navigate('/', { replace: true }) })} disabled={del.isPending}>
                Yes, delete
              </Button>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function SkippedNotice({ files }: { files: string[] }) {
  return (
    <Alert kind="warn">
      Some files in the ZIP were left out because that type of file isn’t allowed: {files.slice(0, 5).join(', ')}
      {files.length > 5 && ` and ${files.length - 5} more`}.
    </Alert>
  );
}

function CoverPanel({ info, actions }: { info: LessonInfo; actions: ReturnType<typeof useCoverActions> }) {
  const input = useRef<HTMLInputElement>(null);
  const l = info.lesson;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-muted">Cover image</h2>
      <div className="aspect-video overflow-hidden rounded-xl ring-1 ring-border">
        {l.coverUrl ? (
          <img src={l.coverUrl} alt="" className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center p-3 text-center text-sm font-bold text-white" style={{ background: coverGradient(l.id) }}>
            {info.coverNeedsCapture ? 'Creating a preview…' : l.title}
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => input.current?.click()} disabled={actions.upload.isPending}>
          <ImagePlus className="size-4" /> {actions.upload.isPending ? 'Uploading…' : 'Upload image'}
        </Button>
        {info.coverCustom && (
          <Button size="sm" variant="ghost" onClick={() => actions.reset.mutate()} title="Go back to an automatic snapshot of the lesson">
            <RotateCcw className="size-4" /> Use automatic
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) actions.upload.mutate(f);
        }}
      />
      {actions.upload.error && <Alert>{actions.upload.error.message}</Alert>}
    </section>
  );
}

export function EditLessonPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const lesson = useLesson(id);
  const source = useLessonSource(id);
  const save = useSaveLesson(id);

  if (lesson.isLoading || source.isLoading) return <Spinner />;
  if (lesson.error || source.error) return <Alert>{(lesson.error ?? source.error)!.message}</Alert>;
  const l = lesson.data!.lesson;
  const src = source.data!;
  return (
    <LessonEditor
      draftKey={id}
      initial={{ title: l.title, html: src.html, displayMode: l.displayMode }}
      baseVersionId={src.versionId}
      assetBaseUrl={src.assetBaseUrl}
      files={src.files}
      saving={save.isPending}
      error={save.error?.message}
      saveLabel="Save changes"
      onSave={(v) => save.mutate(v, { onSuccess: () => navigate(`/lessons/${id}`) })}
    />
  );
}
