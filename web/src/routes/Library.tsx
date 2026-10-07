import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { MonitorPlay, Pencil, Search, Upload, ClipboardPaste } from 'lucide-react';
import { useLessons, useStorage } from '../api/hooks';
import type { Lesson } from '../api/client';
import { Alert, ButtonLink, Input, Spinner } from '../components/ui';
import { coverGradient, formatBytes, timeAgo } from '../lib/format';
import { startPresenting } from '../present/start';

export function LibraryPage() {
  const { data: lessons, isLoading, error } = useLessons();
  const storage = useStorage();
  const [q, setQ] = useState('');
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s || !lessons) return lessons ?? [];
    return lessons.filter((l) => l.title.toLowerCase().includes(s) || l.description.toLowerCase().includes(s));
  }, [lessons, q]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">My Library</h1>
          <p className="mt-1 text-muted">
            {lessons ? `${lessons.length} lesson${lessons.length === 1 ? '' : 's'}` : ' '}
            {storage.data && (
              <span title="Storage used by your lessons, including older versions">
                {' · '}
                {formatBytes(storage.data.used)} of {formatBytes(storage.data.quota)} used
              </span>
            )}
          </p>
        </div>
        <label className="relative w-full sm:w-80">
          <span className="sr-only">Search lessons</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted" />
          <Input type="search" placeholder="Search lessons…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-11" />
        </label>
      </div>

      {error && <Alert>{error.message}</Alert>}
      {isLoading && <Spinner />}
      {lessons && lessons.length === 0 && <EmptyLibrary />}
      {lessons && lessons.length > 0 && filtered.length === 0 && <p className="py-12 text-center text-muted">No lessons match “{q}”.</p>}

      <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {filtered.map((l) => (
          <LessonCard key={l.id} lesson={l} />
        ))}
      </ul>
    </div>
  );
}

function LessonCard({ lesson }: { lesson: Lesson }) {
  const navigate = useNavigate();
  return (
    <li className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-sm transition-shadow hover:shadow-md">
      <Link to={`/lessons/${lesson.id}`} className="relative block aspect-video" aria-label={`Open ${lesson.title}`}>
        {lesson.coverUrl ? (
          <img src={lesson.coverUrl} alt="" loading="lazy" className="absolute inset-0 size-full bg-surface-2 object-cover" />
        ) : (
          <div className="absolute inset-0 grid place-items-center p-4 text-center" style={{ background: coverGradient(lesson.id) }}>
            <span className="line-clamp-3 text-xl font-bold text-white drop-shadow-sm">{lesson.title}</span>
          </div>
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0">
          <Link to={`/lessons/${lesson.id}`} className="line-clamp-2 font-semibold hover:text-brand">
            {lesson.title}
          </Link>
          <p className="mt-0.5 text-sm text-muted">Edited {timeAgo(lesson.updatedAt)}</p>
        </div>
        <div className="mt-auto flex gap-2">
          <button
            type="button"
            onClick={() => startPresenting(navigate, `/present/${lesson.id}`)}
            className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-brand font-semibold text-white hover:bg-brand-hover dark:text-[#0e1120]"
          >
            <MonitorPlay className="size-5" /> Present
          </button>
          <Link
            to={`/lessons/${lesson.id}/edit`}
            className="grid size-10 place-items-center rounded-xl border border-border text-muted hover:bg-surface-2 hover:text-text"
            aria-label={`Edit ${lesson.title}`}
            title="Edit"
          >
            <Pencil className="size-4.5" />
          </Link>
        </div>
      </div>
    </li>
  );
}

function EmptyLibrary() {
  return (
    <div className="rounded-3xl border-2 border-dashed border-border px-6 py-16 text-center">
      <h2 className="text-xl font-bold">Your library is empty</h2>
      <p className="mx-auto mt-2 max-w-md text-muted">Paste the HTML code of a lesson (for example, one made with ChatGPT or Claude), or upload an .html file.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <ButtonLink to="/new" size="lg">
          <ClipboardPaste className="size-5" /> Paste code
        </ButtonLink>
        <ButtonLink to="/new?tab=upload" size="lg" variant="secondary">
          <Upload className="size-5" /> Upload file
        </ButtonLink>
      </div>
    </div>
  );
}
