import { useEffect, useMemo, useRef, useState } from 'react';
import { sharingSummary } from '../lib/sharing';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  ClipboardPaste,
  Copy,
  Folder as FolderIcon,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Inbox,
  LibraryBig,
  ListFilter,
  ListPlus,
  MonitorPlay,
  MoreHorizontal,
  Pencil,
  School,
  Search,
  Share2,
  Star,
  UserMinus,
  Users,
  Tags,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, type Folder, type Lesson, type LessonFilters } from '../api/client';
import { useConfig, useFolderActions, useFolders, useLeaveShare, useLessonActions, useLessons, useMe, useStorage, useTags } from '../api/hooks';
import { useQueryClient } from '@tanstack/react-query';
import { DetailsDialog, FolderSelect } from '../components/DetailsDialog';
import { AddToPlanDialog } from '../components/PlanDialogs';
import { ShareDialog } from '../components/ShareDialog';
import { Dialog } from '../components/Dialog';
import { Menu } from '../components/Menu';
import { useToast } from '../components/Toast';
import { Alert, Button, ButtonLink, Field, Input, Spinner } from '../components/ui';
import { coverGradient, formatBytes, timeAgo } from '../lib/format';
import { folderTree } from '../lib/folders';
import { startPresenting } from '../present/start';

const SORTS = [
  { value: 'updated', label: 'Recently' },
  { value: 'created', label: 'Newest first' },
  { value: 'title', label: 'Title A–Z' },
  { value: 'relevance', label: 'Best match' },
] as const;

type FolderDialog = { kind: 'create'; parentId: string | null } | { kind: 'rename'; folder: Folder } | { kind: 'delete'; folder: Folder } | null;

export function LibraryPage() {
  const [params, setParams] = useSearchParams();
  const scopeParam = params.get('scope');
  const filters: LessonFilters = {
    scope: scopeParam === 'shared' || scopeParam === 'school' ? scopeParam : undefined,
    q: params.get('q') ?? undefined,
    folder: params.get('folder') ?? undefined,
    level: params.get('level') ?? undefined,
    skill: params.get('skill') ?? undefined,
    tag: params.get('tag') ?? undefined,
    favorite: params.get('fav') === '1' || undefined,
    sort: (params.get('sort') as LessonFilters['sort']) ?? undefined,
  };
  const lessons = useLessons(filters);
  const folders = useFolders();
  const storage = useStorage();
  const [folderDialog, setFolderDialog] = useState<FolderDialog>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Read the live URL rather than `params`: navigation renders in a transition, so a filter changed right after
  // clicking a folder link would otherwise be applied on top of the previous page's URL.
  const setParam = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const list = useMemo(() => lessons.data?.pages.flatMap((p) => p.lessons) ?? [], [lessons.data]);
  const total = lessons.data?.pages[0]?.total;
  const filtering = Boolean(filters.q || filters.level || filters.skill || filters.tag);
  const currentFolder = folders.data?.folders.find((f) => f.id === filters.folder);
  const heading =
    filters.scope === 'shared'
      ? 'Shared with me'
      : filters.scope === 'school'
        ? 'School library'
        : filters.favorite
          ? 'Favorites'
          : filters.folder === 'none'
            ? 'Not in a folder'
            : currentFolder
              ? currentFolder.name
              : 'My Library';
  const elsewhere = Boolean(filters.scope || filters.favorite || filters.folder);
  const newLessonQuery = currentFolder ? `?folder=${currentFolder.id}` : '';

  // Infinite scroll: load the next page when the sentinel comes into view.
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && lessons.hasNextPage && !lessons.isFetchingNextPage && lessons.fetchNextPage());
    io.observe(el);
    return () => io.disconnect();
  }, [lessons]);

  const sidebar = (
    <LibrarySidebar
      folders={folders.data?.folders ?? []}
      unfiled={folders.data?.unfiled ?? 0}
      filters={filters}
      onFolderDialog={(d) => {
        setSidebarOpen(false);
        setFolderDialog(d);
      }}
      onNavigate={() => setSidebarOpen(false)}
    />
  );

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      <aside className="hidden lg:block" aria-label="Library sections">
        <div className="sticky top-24 min-h-[calc(100dvh-8rem)] rounded-2xl bg-sidebar p-3 shadow-sm ring-1 ring-brand/10">{sidebar}</div>
      </aside>
      <Dialog open={sidebarOpen} onClose={() => setSidebarOpen(false)} title="Folders">
        {sidebar}
      </Dialog>

      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="mb-2 inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold text-muted hover:text-text lg:hidden"
            >
              <FolderOpen className="size-4" /> Folders
            </button>
            <h1 className="truncate text-2xl font-bold sm:text-3xl">{heading}</h1>
            <p className="mt-1 text-muted">
              {total !== undefined ? `${total} lesson${total === 1 ? '' : 's'}` : ' '}
              {storage.data && !elsewhere && (
                <span title="Storage used by your lessons, including older versions and the trash">
                  {' · '}
                  {formatBytes(storage.data.used)} of {formatBytes(storage.data.quota)} used
                </span>
              )}
            </p>
          </div>
          {currentFolder && (
            <ButtonLink to={`/new${newLessonQuery}`} variant="secondary">
              <ClipboardPaste className="size-4.5" /> New lesson here
            </ButtonLink>
          )}
        </div>

        <FilterBar filters={filters} setParam={setParam} clear={() =>
            setParams(
              () => {
                const prev = new URLSearchParams(window.location.search);
                const keep = new URLSearchParams();
                for (const k of ['scope', 'folder', 'fav', 'sort']) if (prev.get(k)) keep.set(k, prev.get(k)!);
                return keep;
              },
              { replace: true },
            )
          } />

        {lessons.error && <Alert>{lessons.error.message}</Alert>}
        {lessons.isLoading && <Spinner />}
        {total === 0 && !filtering && !elsewhere && <EmptyLibrary />}
        {total === 0 && !filtering && filters.scope === 'shared' && (
          <p className="py-12 text-center text-muted">Nothing here yet. When another teacher shares a lesson with you, it appears here.</p>
        )}
        {total === 0 && !filtering && filters.scope === 'school' && (
          <p className="py-12 text-center text-muted">No lessons in the school library yet. Publish one from its “Share” dialog.</p>
        )}
        {total === 0 && filtering && <p className="py-12 text-center text-muted">No lessons match these filters.</p>}
        {total === 0 && !filtering && filters.favorite && (
          <p className="py-12 text-center text-muted">Star a lesson to see it here.</p>
        )}
        {total === 0 && !filtering && filters.folder && (
          <div className="py-12 text-center text-muted">
            <p>This folder is empty.</p>
            <p className="mt-1 text-sm">Use “Move to folder” in a lesson’s ⋯ menu, or create a new lesson here.</p>
          </div>
        )}

        {/* As many ~17rem cards per row as the (now full-width) page allows. */}
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(17rem,100%),1fr))] gap-5">
          {list.map((l) => (
            <LessonCard key={l.id} lesson={l} />
          ))}
        </ul>
        <div ref={sentinel} />
        {lessons.isFetchingNextPage && <Spinner label="Loading more…" />}
      </div>

      <FolderDialogs state={folderDialog} close={() => setFolderDialog(null)} onDeleted={(id) => filters.folder === id && setParam('folder', undefined)} />
    </div>
  );
}

function LibrarySidebar({
  folders,
  unfiled,
  filters,
  onFolderDialog,
  onNavigate,
}: {
  folders: Folder[];
  unfiled: number;
  filters: LessonFilters;
  onFolderDialog: (d: FolderDialog) => void;
  onNavigate: () => void;
}) {
  const item = (active: boolean) =>
    `flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-3 h-10 text-[15px] font-semibold ${
      active
        ? 'bg-surface text-brand-text shadow-sm ring-1 ring-brand/15'
        : 'text-sidebar-text hover:bg-white/55 hover:text-text dark:hover:bg-white/10'
    }`;
  const all = !filters.folder && !filters.favorite && !filters.scope;
  const { data: cfg } = useConfig();
  return (
    <nav className="space-y-6" aria-label="Library">
      <div className="space-y-1">
        <Link to="/" onClick={onNavigate} className={item(all)} aria-current={all ? 'page' : undefined}>
          <LibraryBig className="size-5 shrink-0" /> All lessons
        </Link>
        <Link to="/?fav=1" onClick={onNavigate} className={item(Boolean(filters.favorite))}>
          <Star className="size-5 shrink-0" /> Favorites
        </Link>
        <Link to="/?scope=shared" onClick={onNavigate} className={item(filters.scope === 'shared')}>
          <Users className="size-5 shrink-0" /> Shared with me
        </Link>
        {cfg?.schoolLibrary && (
          <Link to="/?scope=school" onClick={onNavigate} className={item(filters.scope === 'school')}>
            <School className="size-5 shrink-0" /> School library
          </Link>
        )}
        <Link to="/?folder=none" onClick={onNavigate} className={item(filters.folder === 'none')}>
          <Inbox className="size-5 shrink-0" /> <span className="flex-1">Not in a folder</span>
          <span className="text-xs font-medium text-sidebar-text">{unfiled}</span>
        </Link>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between px-3">
          <h2 className="text-xs font-bold tracking-wide text-sidebar-text uppercase">Folders</h2>
          <button
            type="button"
            onClick={() => onFolderDialog({ kind: 'create', parentId: null })}
            className="grid size-8 place-items-center rounded-lg text-sidebar-text hover:bg-white/55 hover:text-text dark:hover:bg-white/10"
            aria-label="New folder"
            title="New folder"
          >
            <FolderPlus className="size-4.5" />
          </button>
        </div>
        {folders.length === 0 && <p className="px-3 py-2 text-sm text-sidebar-text">No folders yet.</p>}
        <ul className="space-y-0.5">
          {folderTree(folders).map((f) => (
            <li key={f.id} className={`group flex items-center gap-1 ${f.depth ? 'pl-5' : ''}`}>
              <Link to={`/?folder=${f.id}`} onClick={onNavigate} className={item(filters.folder === f.id)} title={f.name}>
                {filters.folder === f.id ? <FolderOpen className="size-4.5 shrink-0" /> : <FolderIcon className="size-4.5 shrink-0" />}
                <span className="flex-1 truncate">{f.name}</span>
                <span className="text-xs font-medium text-sidebar-text">{f.lessonCount}</span>
              </Link>
              <Menu
                subtle
                label={`Folder options for ${f.name}`}
                trigger={<MoreHorizontal className="size-4" />}
                items={[
                  ...(f.depth === 0 ? [{ label: 'New subfolder', icon: <FolderPlus className="size-4" />, onSelect: () => onFolderDialog({ kind: 'create', parentId: f.id }) }] : []),
                  { label: 'Rename', icon: <Pencil className="size-4" />, onSelect: () => onFolderDialog({ kind: 'rename', folder: f }) },
                  { label: 'Delete folder', icon: <Trash2 className="size-4" />, danger: true, onSelect: () => onFolderDialog({ kind: 'delete', folder: f }) },
                ]}
              />
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t border-sidebar-text/15 pt-4">
        <Link to="/trash" onClick={onNavigate} className={item(false)}>
          <Trash2 className="size-5 shrink-0" /> Trash
        </Link>
      </div>
    </nav>
  );
}

function FilterBar({ filters, setParam, clear }: { filters: LessonFilters; setParam: (k: string, v?: string) => void; clear: () => void }) {
  const { data: cfg } = useConfig();
  const { data: tags } = useTags();
  const [q, setQ] = useState(filters.q ?? '');
  const setParamRef = useRef(setParam);
  setParamRef.current = setParam;
  // Debounce typing into the URL (which drives the query).
  useEffect(() => {
    if ((filters.q ?? '') === q.trim()) return;
    const t = setTimeout(() => setParamRef.current('q', q.trim() || undefined), 300);
    return () => clearTimeout(t);
  }, [q, filters.q]);

  // All four selects share one width. On phones they split the row evenly and long labels end in "…".
  const select =
    'h-11 min-w-0 flex-1 truncate rounded-xl border border-border bg-surface pr-6 pl-2 text-sm focus:border-brand focus:ring-3 focus:ring-brand/20 focus:outline-none sm:w-32 sm:flex-none sm:pr-7 sm:pl-3 sm:text-[15px]';
  const active = Boolean(filters.q || filters.level || filters.skill || filters.tag);
  return (
    // Search on the left (next to the sidebar); filters and sorting grouped on the right.
    // At most two rows: when space runs out the whole filter group moves under the search box,
    // and it never wraps inside itself.
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {/* Compact controls so search, filters and sort fit on one row on HD and Full HD screens. */}
      <label className="relative w-full sm:w-auto sm:min-w-56 sm:max-w-sm sm:flex-1">
        <span className="sr-only">Search lessons</span>
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted" />
        <Input type="search" placeholder="Search title, description, tags…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-11" />
      </label>
      <div className="flex w-full flex-nowrap items-center gap-1.5 sm:ml-auto sm:w-auto sm:justify-end sm:gap-2">
      <ListFilter className="size-5 shrink-0 text-muted max-sm:hidden" aria-hidden />
      <select aria-label="Filter by level" className={select} value={filters.level ?? ''} onChange={(e) => setParam('level', e.target.value || undefined)}>
        <option value="">All levels</option>
        {cfg?.levels.map((l) => (
          <option key={l}>{l}</option>
        ))}
      </select>
      <select aria-label="Filter by skill" className={select} value={filters.skill ?? ''} onChange={(e) => setParam('skill', e.target.value || undefined)}>
        <option value="">All skills</option>
        {cfg?.skills.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      {tags && tags.length > 0 && (
        <select aria-label="Filter by tag" className={select} value={filters.tag ?? ''} onChange={(e) => setParam('tag', e.target.value || undefined)}>
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t.tag} value={t.tag}>
              {t.tag} ({t.count})
            </option>
          ))}
        </select>
      )}
      <select
        aria-label="Sort"
        className={select}
        value={filters.sort ?? (filters.q ? 'relevance' : 'updated')}
        onChange={(e) => setParam('sort', e.target.value)}
      >
        {SORTS.filter((s) => s.value !== 'relevance' || filters.q).map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      {active && (
        <button
          type="button"
          onClick={() => {
            setQ('');
            clear();
          }}
          aria-label="Clear search and filters"
          title="Clear search and filters"
          className="grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-surface-2 hover:text-text"
        >
          <X className="size-5" />
        </button>
      )}
      </div>
    </div>
  );
}

function LessonCard({ lesson }: { lesson: Lesson }) {
  const navigate = useNavigate();
  const actions = useLessonActions();
  const toast = useToast();
  const qc = useQueryClient();
  const [details, setDetails] = useState(false);
  const [moving, setMoving] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [sharing, setSharing] = useState(false);
  const leave = useLeaveShare();
  const { data: me } = useMe();
  const isOwner = lesson.permission === 'owner';
  const canEdit = isOwner || lesson.permission === 'edit';
  const shared = sharingSummary(lesson.sharing);

  const trash = async () => {
    await api('DELETE', `/api/lessons/${lesson.id}`);
    qc.invalidateQueries();
    toast(`“${lesson.title}” moved to the trash`, {
      label: 'Undo',
      run: () => api('POST', `/api/trash/${lesson.id}/restore`).then(() => qc.invalidateQueries()),
    });
  };

  const labels = [...lesson.levels, ...lesson.skills];
  return (
    <li className="group flex flex-col rounded-2xl border border-border bg-surface shadow-sm transition-shadow hover:shadow-md">
      <div className="relative">
        <Link to={`/lessons/${lesson.id}`} className="relative block aspect-video overflow-hidden rounded-t-2xl" aria-label={`Open ${lesson.title}`}>
          {lesson.coverUrl ? (
            <img src={lesson.coverUrl} alt="" loading="lazy" className="absolute inset-0 size-full bg-surface-2 object-cover" />
          ) : (
            <div className="absolute inset-0 grid place-items-center p-4 text-center" style={{ background: coverGradient(lesson.id) }}>
              <span className="line-clamp-3 text-xl font-bold text-white drop-shadow-sm">{lesson.title}</span>
            </div>
          )}
        </Link>
        <button
          type="button"
          onClick={() => actions.favorite.mutate({ id: lesson.id, favorite: !lesson.favorite })}
          aria-pressed={lesson.favorite}
          aria-label={lesson.favorite ? `Remove ${lesson.title} from favorites` : `Add ${lesson.title} to favorites`}
          title={lesson.favorite ? 'Remove from favorites' : 'Add to favorites'}
          className={`absolute top-2 left-2 grid size-10 place-items-center rounded-full bg-black/45 backdrop-blur transition-opacity hover:bg-black/60 ${
            lesson.favorite ? 'opacity-100' : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100'
          }`}
        >
          <Star className={`size-5 ${lesson.favorite ? 'fill-amber-400 text-amber-400' : 'text-white'}`} />
        </button>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0">
          <Link to={`/lessons/${lesson.id}`} className="line-clamp-2 font-semibold hover:text-brand">
            {lesson.title}
          </Link>
          <p className="mt-0.5 text-sm text-muted">
            {lesson.owner ? (
              <>
                by <span className="font-medium text-text">{lesson.owner.name}</span>
                {lesson.permission === 'edit' ? ' · you can edit' : ''}
              </>
            ) : (
              <>
                Edited {timeAgo(lesson.updatedAt)}
                {lesson.schoolShared && ' · in school library'}
              </>
            )}
          </p>
          {labels.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {labels.slice(0, 4).map((l) => (
                <span key={l} className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-muted">
                  {l}
                </span>
              ))}
              {labels.length > 4 && <span className="px-1 text-xs font-semibold text-muted">+{labels.length - 4}</span>}
            </div>
          )}
        </div>
        <div className="mt-auto flex gap-2">
          <button
            type="button"
            onClick={() => startPresenting(navigate, `/present/${lesson.id}`)}
            className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-brand font-semibold text-white hover:bg-brand-hover dark:text-[#2a1a24]"
          >
            <MonitorPlay className="size-5" /> Present
          </button>
          {canEdit && (
            <Link
              to={`/lessons/${lesson.id}/edit`}
              className="grid size-10 place-items-center rounded-xl border border-border text-muted hover:bg-surface-2 hover:text-text"
              aria-label={`Edit code of ${lesson.title}`}
              title="Edit code"
            >
              <Pencil className="size-4.5" />
            </Link>
          )}
          {shared && (
            <button
              type="button"
              onClick={() => setSharing(true)}
              className="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand-text hover:bg-brand hover:text-white dark:hover:text-[#2a1a24]"
              aria-label={`${shared}. Manage sharing of ${lesson.title}`}
              title={shared}
            >
              <Share2 className="size-4.5" />
            </button>
          )}
          <Menu
            label={`More actions for ${lesson.title}`}
            trigger={<MoreHorizontal className="size-5" />}
            items={
              isOwner
                ? [
                    // A shared lesson already has its own Share button on the card.
                    ...(shared ? [] : [{ label: 'Share…', icon: <Share2 className="size-4" />, onSelect: () => setSharing(true) }]),
                    { label: 'Edit details', icon: <Tags className="size-4" />, onSelect: () => setDetails(true) },
                    { label: 'Add to lesson plan…', icon: <ListPlus className="size-4" />, onSelect: () => setPlanning(true) },
                    { label: 'Move to folder…', icon: <FolderInput className="size-4" />, onSelect: () => setMoving(true) },
                    {
                      label: 'Duplicate',
                      icon: <Copy className="size-4" />,
                      onSelect: () => actions.duplicate.mutate(lesson.id, { onSuccess: () => toast(`Copied “${lesson.title}”`) }),
                    },
                    { label: 'Move to trash', icon: <Trash2 className="size-4" />, danger: true, onSelect: trash },
                  ]
                : [
                    {
                      label: 'Save a copy to my library',
                      icon: <Copy className="size-4" />,
                      onSelect: () =>
                        actions.duplicate.mutate(lesson.id, {
                          onSuccess: (r) => toast(`Saved a copy of “${lesson.title}”`, { label: 'Open', run: () => navigate(`/lessons/${r.id}`) }),
                          onError: (e) => toast(e.message),
                        }),
                    },
                    { label: 'Add to lesson plan…', icon: <ListPlus className="size-4" />, onSelect: () => setPlanning(true) },
                    ...(canEdit ? [{ label: 'Edit details', icon: <Tags className="size-4" />, onSelect: () => setDetails(true) }] : []),
                    ...(me && !lesson.schoolShared
                      ? [
                          {
                            label: 'Remove from “Shared with me”',
                            icon: <UserMinus className="size-4" />,
                            danger: true,
                            onSelect: () => leave.mutate({ lessonId: lesson.id, userId: me.id }),
                          },
                        ]
                      : []),
                  ]
            }
          />
        </div>
      </div>
      <DetailsDialog lesson={lesson} open={details} onClose={() => setDetails(false)} />
      <MoveDialog lesson={lesson} open={moving} onClose={() => setMoving(false)} />
      <AddToPlanDialog lessonId={lesson.id} lessonTitle={lesson.title} open={planning} onClose={() => setPlanning(false)} />
      {isOwner && <ShareDialog lessonId={lesson.id} title={lesson.title} open={sharing} onClose={() => setSharing(false)} />}
    </li>
  );
}

function MoveDialog({ lesson, open, onClose }: { lesson: Lesson; open: boolean; onClose: () => void }) {
  const [target, setTarget] = useState<string | null>(lesson.folderId);
  const { move } = useLessonActions();
  useEffect(() => {
    if (open) setTarget(lesson.folderId);
  }, [open, lesson.folderId]);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Move “${lesson.title}”`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={move.isPending} onClick={() => move.mutate({ id: lesson.id, folderId: target }, { onSuccess: onClose })}>
            Move
          </Button>
        </>
      }
    >
      <label htmlFor="move-folder" className="mb-2 block text-sm font-semibold">
        Folder
      </label>
      <FolderSelect id="move-folder" value={target} onChange={setTarget} />
      {move.error && <div className="mt-3"><Alert>{move.error.message}</Alert></div>}
    </Dialog>
  );
}

function FolderDialogs({ state, close, onDeleted }: { state: FolderDialog; close: () => void; onDeleted: (id: string) => void }) {
  const { create, rename, remove } = useFolderActions();
  const [name, setName] = useState('');
  useEffect(() => {
    setName(state?.kind === 'rename' ? state.folder.name : '');
    create.reset();
    rename.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  const err = create.error ?? rename.error ?? remove.error;

  if (state?.kind === 'delete') {
    return (
      <Dialog
        open
        onClose={close}
        title={`Delete folder “${state.folder.name}”?`}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => remove.mutate(state.folder.id, { onSuccess: () => (onDeleted(state.folder.id), close()) })}>
              Delete folder
            </Button>
          </>
        }
      >
        <p>The folder{state.folder.parentId ? '' : ' and its subfolders'} will be removed. The lessons inside are kept and moved to “Not in a folder”.</p>
        {err && <div className="mt-3"><Alert>{err.message}</Alert></div>}
      </Dialog>
    );
  }

  const submit = () => {
    if (!name.trim() || !state) return;
    if (state.kind === 'create') create.mutate({ name: name.trim(), parentId: state.parentId }, { onSuccess: close });
    else rename.mutate({ id: state.folder.id, name: name.trim() }, { onSuccess: close });
  };
  return (
    <Dialog
      open={Boolean(state)}
      onClose={close}
      title={state?.kind === 'rename' ? 'Rename folder' : state?.kind === 'create' && state.parentId ? 'New subfolder' : 'New folder'}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!name.trim()}>
            {state?.kind === 'rename' ? 'Rename' : 'Create'}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="space-y-3"
      >
        <Field label="Folder name">
          <Input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Grade 6, Unit 3, IELTS Writing" />
        </Field>
        {err && <Alert>{err.message}</Alert>}
      </form>
    </Dialog>
  );
}

function EmptyLibrary() {
  return (
    <div className="rounded-3xl border-2 border-dashed border-border px-6 py-16 text-center">
      <h2 className="text-xl font-bold">Your library is empty</h2>
      <p className="mx-auto mt-2 max-w-md text-muted">Paste the HTML code of a lesson (for example, one made with ChatGPT or Claude), or upload an .html or .zip file.</p>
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
