import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, MonitorPlay, Pencil, Trash2 } from 'lucide-react';
import { useDeleteLesson, useLesson, useLessonSource, useSaveLesson, useViewInfo } from '../api/hooks';
import { LessonEditor, DISPLAY_MODES } from '../components/LessonEditor';
import { LessonFrame } from '../components/LessonFrame';
import { Alert, Button, ButtonLink, Segmented, Spinner } from '../components/ui';
import { timeAgo, formatBytes } from '../lib/format';
import { startPresenting } from '../present/start';

export function LessonDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const lesson = useLesson(id);
  const view = useViewInfo(id);
  const save = useSaveLesson(id);
  const del = useDeleteLesson();
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (lesson.isLoading) return <Spinner />;
  if (lesson.error) return <Alert>{lesson.error.message}</Alert>;
  const l = lesson.data!.lesson;

  return (
    <div className="space-y-5">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text">
        <ArrowLeft className="size-4" /> My Library
      </Link>
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold break-words sm:text-3xl">{l.title}</h1>
          <p className="mt-1 text-muted">
            Edited {timeAgo(l.updatedAt)} · {formatBytes(l.size)}
            {lesson.data!.fileCount > 1 && ` · ${lesson.data!.fileCount} files`}
          </p>
          {l.description && <p className="mt-3 max-w-3xl whitespace-pre-line">{l.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={() => startPresenting(navigate, `/present/${id}`)}>
            <MonitorPlay className="size-5" /> Present
          </Button>
          {lesson.data!.canEdit && (
            <ButtonLink to={`/lessons/${id}/edit`} size="lg" variant="secondary">
              <Pencil className="size-5" /> Edit
            </ButtonLink>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold text-muted">Display on screen:</span>
        <Segmented
          label="Display mode"
          value={l.displayMode}
          onChange={(displayMode) => save.mutate({ displayMode })}
          options={DISPLAY_MODES}
        />
      </div>

      <div className="aspect-video w-full max-w-5xl overflow-hidden rounded-2xl bg-black shadow-sm ring-1 ring-border">
        {view.data && <LessonFrame src={view.data.contentUrl} title={l.title} mode={l.displayMode} className="size-full" />}
      </div>

      {lesson.data!.isOwner && (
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

export function EditLessonPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const lesson = useLesson(id);
  const source = useLessonSource(id);
  const save = useSaveLesson(id);

  if (lesson.isLoading || source.isLoading) return <Spinner />;
  if (lesson.error || source.error) return <Alert>{(lesson.error ?? source.error)!.message}</Alert>;
  if (source.data === null) {
    return <Alert kind="info">This lesson has several files, so it can't be edited as code here. Upload a new version instead.</Alert>;
  }
  const l = lesson.data!.lesson;
  return (
    <LessonEditor
      initial={{ title: l.title, html: source.data!, displayMode: l.displayMode }}
      saving={save.isPending}
      error={save.error?.message}
      saveLabel="Save changes"
      onSave={(v) => save.mutate(v, { onSuccess: () => navigate(`/lessons/${id}`) })}
    />
  );
}
