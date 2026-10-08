import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Copy, ListPlus, Share2, Users, FileUp, Folder as FolderIcon, History, ImagePlus, MonitorPlay, Pencil, RotateCcw, Star, Tags, Trash2 } from 'lucide-react';
import {
  useCoverActions,
  useDeleteLesson,
  useFolders,
  useLesson,
  useLessonActions,
  useLessonSource,
  useSaveLesson,
  useUploadLesson,
  useViewInfo,
} from '../api/hooks';
import type { LessonInfo } from '../api/client';
import { LessonEditor, DISPLAY_MODES } from '../components/LessonEditor';
import { DetailsDialog } from '../components/DetailsDialog';
import { AddToPlanDialog } from '../components/PlanDialogs';
import { ShareDialog } from '../components/ShareDialog';
import { useToast } from '../components/Toast';
import { folderPath } from '../lib/folders';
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
  const actions = useLessonActions();
  const folders = useFolders();
  const toast = useToast();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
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
          <div className="flex items-start gap-2">
            <h1 className="text-2xl font-bold break-words sm:text-3xl">{l.title}</h1>
            <button
              type="button"
              onClick={() => actions.favorite.mutate({ id, favorite: !l.favorite })}
              aria-pressed={l.favorite}
              aria-label={l.favorite ? 'Remove from favorites' : 'Add to favorites'}
              title={l.favorite ? 'Remove from favorites' : 'Add to favorites'}
              className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl text-muted hover:bg-surface-2"
            >
              <Star className={`size-6 ${l.favorite ? 'fill-amber-400 text-amber-400' : ''}`} />
            </button>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-1 text-muted">
            Edited {timeAgo(l.updatedAt)} · {formatBytes(l.size)}
            {info.fileCount > 1 && ` · ${info.fileCount} files`}
            {l.folderId && folders.data && (
              <Link to={`/?folder=${l.folderId}`} className="inline-flex items-center gap-1 font-medium hover:text-text">
                · <FolderIcon className="size-4" /> {folderPath(folders.data.folders, l.folderId)}
              </Link>
            )}
          </p>
          {l.owner && (
            <p className="mt-2 inline-flex items-center gap-2 rounded-full bg-brand-soft px-3 py-1 text-sm font-semibold text-brand-text">
              <Users className="size-4" />
              {l.schoolShared && l.permission === 'view' ? 'School library' : 'Shared'} by {l.owner.name} · you can {l.permission === 'edit' ? 'view and edit' : 'view'}
            </p>
          )}
          {(l.levels.length > 0 || l.skills.length > 0 || l.tags.length > 0) && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[...l.levels, ...l.skills].map((x) => (
                <span key={x} className="rounded-full bg-brand-soft px-3 py-1 text-sm font-semibold text-brand-text">
                  {x}
                </span>
              ))}
              {l.tags.map((t) => (
                <Link key={t} to={`/?tag=${encodeURIComponent(t)}`} className="rounded-full bg-surface-2 px-3 py-1 text-sm font-semibold text-muted hover:text-text">
                  #{t}
                </Link>
              ))}
            </div>
          )}
          {l.description && <p className="mt-3 max-w-3xl whitespace-pre-line">{l.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={() => startPresenting(navigate, `/present/${id}`)}>
            <MonitorPlay className="size-5" /> Present
          </Button>
          {info.isOwner && (
            <Button size="lg" variant="secondary" onClick={() => setShareOpen(true)}>
              <Share2 className="size-5" /> Share
            </Button>
          )}
          {info.canEdit && (
            <ButtonLink to={`/lessons/${id}/edit`} size="lg" variant="secondary">
              <Pencil className="size-5" /> Edit code
            </ButtonLink>
          )}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-muted">Display on screen:</span>
            {info.canEdit ? (
              <Segmented label="Display mode" value={l.displayMode} onChange={(displayMode) => save.mutate({ displayMode })} options={DISPLAY_MODES} />
            ) : (
              <span className="text-sm font-semibold">{DISPLAY_MODES.find((m) => m.value === l.displayMode)?.label}</span>
            )}
          </div>
          <div
            className="aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-sm ring-1 ring-border"
            // Keep the whole 16:9 preview on screen on wide monitors: limit its width by the available height.
            style={{ maxWidth: 'max(28rem, calc((100dvh - 24rem) * 16 / 9))' }}
          >
            {view.data ? (
              <LessonFrame ref={frame} src={view.data.contentUrl} title={l.title} mode={l.displayMode} onMessage={onMessage} className="size-full" />
            ) : view.error ? (
              <div className="grid size-full place-items-center p-6 text-center text-white">
                <div className="space-y-3">
                  <p>The preview couldn’t be loaded: {view.error.message}</p>
                  <Button variant="secondary" size="sm" onClick={() => view.refetch()}>
                    Try again
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {!info.canEdit && (
          <aside className="space-y-2">
            <h2 className="text-sm font-semibold text-muted">Use this lesson</h2>
            <Button
              variant="secondary"
              className="w-full justify-start"
              disabled={actions.duplicate.isPending}
              onClick={() => actions.duplicate.mutate(id, { onSuccess: (r) => (toast('Saved to your library'), navigate(`/lessons/${r.id}`)) })}
            >
              <Copy className="size-4.5" /> Save a copy to my library
            </Button>
            <Button variant="secondary" className="w-full justify-start" onClick={() => setPlanOpen(true)}>
              <ListPlus className="size-4.5" /> Add to lesson plan
            </Button>
            {actions.duplicate.error && <Alert>{actions.duplicate.error.message}</Alert>}
            <p className="pt-1 text-xs text-muted">A copy is yours to change; the original stays as it is.</p>
          </aside>
        )}
        {info.canEdit && (
          <aside className="space-y-5">
            <section className="space-y-2">
              <h2 className="text-sm font-semibold text-muted">Organise</h2>
              <Button variant="secondary" className="w-full justify-start" onClick={() => setDetailsOpen(true)}>
                <Tags className="size-4.5" /> Edit details
              </Button>
              <Button variant="secondary" className="w-full justify-start" onClick={() => setPlanOpen(true)}>
                <ListPlus className="size-4.5" /> Add to lesson plan
              </Button>
              <Button
                variant="secondary"
                className="w-full justify-start"
                disabled={actions.duplicate.isPending}
                onClick={() => actions.duplicate.mutate(id, { onSuccess: (r) => (toast('Copy created'), navigate(`/lessons/${r.id}`)) })}
              >
                <Copy className="size-4.5" /> {info.isOwner ? 'Duplicate' : 'Save a copy to my library'}
              </Button>
            </section>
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
        <div className="border-t border-border pt-5">
          <Button
            variant="danger"
            disabled={del.isPending}
            onClick={() =>
              del.mutate(id, {
                onSuccess: () => {
                  toast(`“${l.title}” moved to the trash`, { label: 'Open trash', run: () => navigate('/trash') });
                  navigate('/', { replace: true });
                },
              })
            }
          >
            <Trash2 className="size-4.5" /> Move to trash
          </Button>
        </div>
      )}
      <DetailsDialog lesson={l} open={detailsOpen} onClose={() => setDetailsOpen(false)} />
      <AddToPlanDialog lessonId={l.id} lessonTitle={l.title} open={planOpen} onClose={() => setPlanOpen(false)} />
      {info.isOwner && <ShareDialog lessonId={l.id} title={l.title} open={shareOpen} onClose={() => setShareOpen(false)} />}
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
