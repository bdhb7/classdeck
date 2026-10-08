import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  api,
  setCsrfToken,
  ApiError,
  type Draft,
  type Folder,
  type Lesson,
  type LessonFilters,
  type LessonMeta,
  type PlaylistDetail,
  type PlaylistSummary,
  type PresentItem,
  type PublicLink,
  type PublicView,
  type ShareInfo,
  type Notification,
  type AdminSettings,
  type AdminUser,
  type AuditEntry,
  type Invite,
  type TrashedLesson,
  type LessonInfo,
  type LessonSource,
  type User,
  type Version,
  type ViewInfo,
  type DisplayMode,
} from './client';

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        const r = await api<{ user: User; csrfToken: string }>('GET', '/api/auth/me');
        setCsrfToken(r.csrfToken);
        return r.user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export const useAuthStatus = () =>
  useQuery({ queryKey: ['auth-status'], queryFn: () => api<{ needsSetup: boolean; registrationOpen: boolean; email: boolean }>('GET', '/api/auth/status') });

export function useAuthAction(kind: 'login' | 'register' | 'logout') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body?: Record<string, string>) => api('POST', `/api/auth/${kind}`, body ?? {}),
    onSuccess: async () => {
      if (kind === 'logout') setCsrfToken('');
      qc.clear();
      await qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

/** Everything that may change when a lesson's content changes. */
function invalidateLesson(qc: QueryClient, id?: string) {
  for (const k of ['lessons', 'storage', 'folders', 'tags', 'trash']) qc.invalidateQueries({ queryKey: [k] });
  if (!id) return;
  for (const k of ['lesson', 'lesson-source', 'lesson-view', 'versions', 'draft']) qc.invalidateQueries({ queryKey: [k, id] });
}

const PAGE = 48;

/** Library listing with search/filters; loads more pages as the teacher scrolls. */
export function useLessons(filters: LessonFilters = {}) {
  return useInfiniteQuery({
    queryKey: ['lessons', filters],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(filters)) if (v !== undefined && v !== '' && v !== false) p.set(k, String(v === true ? 1 : v));
      p.set('limit', String(PAGE));
      p.set('offset', String(pageParam));
      return api<{ total: number; lessons: Lesson[] }>('GET', `/api/lessons?${p}`);
    },
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, pg) => n + pg.lessons.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });
}

export const useFolders = () => useQuery({ queryKey: ['folders'], queryFn: () => api<{ folders: Folder[]; unfiled: number }>('GET', '/api/folders') });

export function useFolderActions() {
  const qc = useQueryClient();
  const done = () => invalidateLesson(qc);
  return {
    create: useMutation({ mutationFn: (b: { name: string; parentId?: string | null }) => api<{ id: string }>('POST', '/api/folders', b), onSuccess: done }),
    rename: useMutation({ mutationFn: (b: { id: string; name: string }) => api('PATCH', `/api/folders/${b.id}`, { name: b.name }), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => api('DELETE', `/api/folders/${id}`), onSuccess: done }),
  };
}

export const useTags = () => useQuery({ queryKey: ['tags'], queryFn: () => api<{ tags: { tag: string; count: number }[] }>('GET', '/api/tags').then((r) => r.tags) });

export function useLessonActions() {
  const qc = useQueryClient();
  return {
    favorite: useMutation({
      mutationFn: (b: { id: string; favorite: boolean }) => api('PUT', `/api/lessons/${b.id}/favorite`, { favorite: b.favorite }),
      onSuccess: (_r, b) => invalidateLesson(qc, b.id),
    }),
    duplicate: useMutation({ mutationFn: (id: string) => api<{ id: string }>('POST', `/api/lessons/${id}/duplicate`), onSuccess: () => invalidateLesson(qc) }),
    move: useMutation({
      mutationFn: (b: { id: string; folderId: string | null }) => api('PUT', `/api/lessons/${b.id}`, { folderId: b.folderId }),
      onSuccess: (_r, b) => invalidateLesson(qc, b.id),
    }),
  };
}

export const useTrash = () => useQuery({ queryKey: ['trash'], queryFn: () => api<{ days: number; lessons: TrashedLesson[] }>('GET', '/api/trash') });

export function useTrashActions() {
  const qc = useQueryClient();
  const done = () => invalidateLesson(qc);
  return {
    restore: useMutation({ mutationFn: (id: string) => api('POST', `/api/trash/${id}/restore`), onSuccess: done }),
    purge: useMutation({ mutationFn: (id: string) => api('DELETE', `/api/trash/${id}`), onSuccess: done }),
    empty: useMutation({ mutationFn: () => api('DELETE', '/api/trash'), onSuccess: done }),
  };
}

export const useStorage = () => useQuery({ queryKey: ['storage'], queryFn: () => api<{ used: number; quota: number }>('GET', '/api/storage') });

export const useLesson = (id: string) => useQuery({ queryKey: ['lesson', id], queryFn: () => api<LessonInfo>('GET', `/api/lessons/${id}`) });

export const useLessonSource = (id: string) =>
  useQuery({ queryKey: ['lesson-source', id], queryFn: () => api<LessonSource>('GET', `/api/lessons/${id}/source`), staleTime: 0, gcTime: 0 });

export const useViewInfo = (id: string) =>
  useQuery({ queryKey: ['lesson-view', id], queryFn: () => api<ViewInfo>('GET', `/api/lessons/${id}/view`), staleTime: 60 * 60_000 });

export function useSaveLesson(id?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: LessonMeta & { folderId?: string | null }) =>
      id ? api<{ ok: true }>('PUT', `/api/lessons/${id}`, body).then(() => ({ id })) : api<{ id: string }>('POST', '/api/lessons', body),
    onSuccess: ({ id: savedId }) => invalidateLesson(qc, savedId),
  });
}

/** Upload a new lesson (no id) or replace an existing lesson's content (with id). Accepts .html and .zip. */
export function useUploadLesson(id?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: File | { file: File; folderId?: string | null }) => {
      const { file, folderId } = input instanceof File ? { file: input, folderId: null } : input;
      const fd = new FormData();
      if (folderId) fd.append('folderId', folderId);
      fd.append('file', file);
      return api<{ id: string; skipped: string[] }>('POST', id ? `/api/lessons/${id}/upload` : '/api/lessons/upload', fd);
    },
    onSuccess: (r) => invalidateLesson(qc, r.id),
  });
}

export function useDeleteLesson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api('DELETE', `/api/lessons/${id}`),
    onSuccess: () => invalidateLesson(qc),
  });
}

export const useVersions = (id: string) =>
  useQuery({ queryKey: ['versions', id], queryFn: () => api<{ keep: number; versions: Version[] }>('GET', `/api/lessons/${id}/versions`) });

export const useVersionView = (id: string, vid?: string) =>
  useQuery({
    queryKey: ['version-view', id, vid],
    queryFn: () => api<{ contentUrl: string }>('GET', `/api/lessons/${id}/versions/${vid}/view`),
    enabled: Boolean(vid),
    staleTime: 60 * 60_000,
  });

export function useRestoreVersion(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vid: string) => api('POST', `/api/lessons/${id}/versions/${vid}/restore`),
    onSuccess: () => invalidateLesson(qc, id),
  });
}

export function useCoverActions(id: string) {
  const qc = useQueryClient();
  const done = () => {
    qc.invalidateQueries({ queryKey: ['lesson', id] });
    qc.invalidateQueries({ queryKey: ['lessons'] });
  };
  return {
    upload: useMutation({
      mutationFn: (file: File) => {
        const fd = new FormData();
        fd.append('file', file);
        return api('POST', `/api/lessons/${id}/cover`, fd);
      },
      onSuccess: done,
    }),
    reset: useMutation({ mutationFn: () => api('DELETE', `/api/lessons/${id}/cover`), onSuccess: done }),
    auto: useMutation({
      mutationFn: (b: { versionId: string; dataUrl: string }) => api('POST', `/api/lessons/${id}/cover/auto`, b),
      onSuccess: done,
    }),
  };
}

export const useDraft = (key: string) =>
  useQuery({ queryKey: ['draft', key], queryFn: () => api<{ draft: Draft | null }>('GET', `/api/drafts/${key}`).then((r) => r.draft), staleTime: 0, gcTime: 0 });

export const saveDraft = (key: string, d: Omit<Draft, 'updatedAt'>) => api<{ savedAt: number }>('PUT', `/api/drafts/${key}`, d);
export const discardDraft = (key: string) => api('DELETE', `/api/drafts/${key}`);

export const useConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: () => api<{ contentOrigin: string; cdnAllowlist: string[]; levels: string[]; skills: string[]; schoolLibrary: boolean; email: boolean }>('GET', '/api/config'), staleTime: Infinity });

// ---- lesson plans ----

export const usePlaylists = () => useQuery({ queryKey: ['playlists'], queryFn: () => api<{ playlists: PlaylistSummary[] }>('GET', '/api/playlists').then((r) => r.playlists) });

export const usePlaylist = (id: string) => useQuery({ queryKey: ['playlist', id], queryFn: () => api<PlaylistDetail>('GET', `/api/playlists/${id}`) });

export const usePresentPlaylist = (id: string) =>
  useQuery({
    queryKey: ['playlist-present', id],
    queryFn: () => api<{ title: string; items: PresentItem[] }>('GET', `/api/playlists/${id}/present`),
    staleTime: 60 * 60_000,
    refetchOnWindowFocus: false,
  });

export function usePlaylistActions(id?: string) {
  const qc = useQueryClient();
  const done = () => {
    qc.invalidateQueries({ queryKey: ['playlists'] });
    if (id) {
      qc.invalidateQueries({ queryKey: ['playlist', id] });
      qc.invalidateQueries({ queryKey: ['playlist-present', id] });
    }
  };
  return {
    create: useMutation({
      mutationFn: (b: { title: string; description?: string; lessonIds?: string[] }) => api<{ id: string }>('POST', '/api/playlists', b),
      onSuccess: done,
    }),
    update: useMutation({ mutationFn: (b: { title?: string; description?: string }) => api('PUT', `/api/playlists/${id}`, b), onSuccess: done }),
    remove: useMutation({ mutationFn: (pid: string) => api('DELETE', `/api/playlists/${pid}`), onSuccess: done }),
    duplicate: useMutation({ mutationFn: (pid: string) => api<{ id: string }>('POST', `/api/playlists/${pid}/duplicate`), onSuccess: done }),
    addLessons: useMutation({
      mutationFn: (b: { playlistId: string; lessonIds: string[] }) => api('POST', `/api/playlists/${b.playlistId}/items`, { lessonIds: b.lessonIds }),
      onSuccess: (_r, b) => {
        qc.invalidateQueries({ queryKey: ['playlists'] });
        qc.invalidateQueries({ queryKey: ['playlist', b.playlistId] });
        qc.invalidateQueries({ queryKey: ['playlist-present', b.playlistId] });
      },
    }),
    removeItem: useMutation({ mutationFn: (itemId: string) => api('DELETE', `/api/playlists/${id}/items/${itemId}`), onSuccess: done }),
    setNote: useMutation({
      mutationFn: (b: { itemId: string; note: string }) => api('PATCH', `/api/playlists/${id}/items/${b.itemId}`, { note: b.note }),
      onSuccess: () => qc.invalidateQueries({ queryKey: ['playlist-present', id] }),
    }),
    reorder: useMutation({
      mutationFn: (itemIds: string[]) => api('PUT', `/api/playlists/${id}/order`, { itemIds }),
      onSettled: done,
    }),
  };
}

// ---- sharing ----

export const useShares = (lessonId: string, enabled = true) =>
  useQuery({ queryKey: ['shares', lessonId], queryFn: () => api<ShareInfo>('GET', `/api/lessons/${lessonId}/shares`), enabled });

export function useShareActions(lessonId: string) {
  const qc = useQueryClient();
  const done = () => {
    qc.invalidateQueries({ queryKey: ['shares', lessonId] });
    qc.invalidateQueries({ queryKey: ['lesson', lessonId] });
    qc.invalidateQueries({ queryKey: ['lessons'] });
  };
  return {
    add: useMutation({ mutationFn: (b: { email: string; permission: 'view' | 'edit' }) => api('POST', `/api/lessons/${lessonId}/shares`, b), onSuccess: done }),
    change: useMutation({
      mutationFn: (b: { userId: string; permission: 'view' | 'edit' }) => api('PATCH', `/api/lessons/${lessonId}/shares/${b.userId}`, { permission: b.permission }),
      onSuccess: done,
    }),
    remove: useMutation({ mutationFn: (userId: string) => api('DELETE', `/api/lessons/${lessonId}/shares/${userId}`), onSuccess: done }),
    school: useMutation({ mutationFn: (published: boolean) => api('PUT', `/api/lessons/${lessonId}/school`, { published }), onSuccess: done }),
  };
}

/** Public link of a lesson or a lesson plan. */
export function useLinkActions(kind: 'lessons' | 'playlists', id: string) {
  const qc = useQueryClient();
  const key = kind === 'lessons' ? ['shares', id] : ['plan-link', id];
  const done = () => qc.invalidateQueries({ queryKey: key });
  return {
    create: useMutation({
      mutationFn: (expiresInDays: number | null) => api<{ link: PublicLink }>('POST', `/api/${kind}/${id}/link`, { expiresInDays }),
      onSuccess: done,
    }),
    revoke: useMutation({ mutationFn: () => api('DELETE', `/api/${kind}/${id}/link`), onSuccess: done }),
  };
}

export const usePlanLink = (id: string, enabled = true) =>
  useQuery({ queryKey: ['plan-link', id], queryFn: () => api<{ link: PublicLink | null }>('GET', `/api/playlists/${id}/link`).then((r) => r.link), enabled });

export function useLeaveShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { lessonId: string; userId: string }) => api('DELETE', `/api/lessons/${b.lessonId}/shares/${b.userId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lessons'] }),
  });
}

export const useNotifications = (enabled: boolean) =>
  useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ unread: number; items: Notification[] }>('GET', '/api/notifications'),
    enabled,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

export function useMarkNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api('POST', '/api/notifications/read'), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
}

export const usePublicView = (token: string) =>
  useQuery({ queryKey: ['public', token], queryFn: () => api<PublicView>('GET', `/api/public/${token}`), retry: false, staleTime: 60 * 60_000 });

// ---- profile & account recovery ----

export function useProfileActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['me'] });
  return {
    rename: useMutation({ mutationFn: (name: string) => api('PUT', '/api/me', { name }), onSuccess: refresh }),
    password: useMutation({ mutationFn: (b: { current: string; password: string }) => api('POST', '/api/me/password', b) }),
    avatar: useMutation({
      mutationFn: (file: File) => {
        const fd = new FormData();
        fd.append('file', file);
        return api('POST', '/api/me/avatar', fd);
      },
      onSuccess: refresh,
    }),
    removeAvatar: useMutation({ mutationFn: () => api('DELETE', '/api/me/avatar'), onSuccess: refresh }),
  };
}

export const useInviteInfo = (token: string) =>
  useQuery({ queryKey: ['invite', token], queryFn: () => api<{ email: string | null; role: string }>('GET', `/api/auth/invite/${token}`), retry: false });

export const useResetInfo = (token: string) =>
  useQuery({ queryKey: ['reset', token], queryFn: () => api<{ email: string; name: string }>('GET', `/api/auth/reset/${token}`), retry: false });

export function useAccountRecovery() {
  const qc = useQueryClient();
  return {
    forgot: useMutation({ mutationFn: (email: string) => api<{ ok: true; email: boolean }>('POST', '/api/auth/forgot', { email }) }),
    reset: useMutation({
      mutationFn: (b: { token: string; password: string }) => api('POST', '/api/auth/reset', b),
      onSuccess: () => {
        qc.clear();
        return qc.invalidateQueries({ queryKey: ['me'] });
      },
    }),
  };
}

// ---- admin ----

export const useAdminOverview = () =>
  useQuery({
    queryKey: ['admin', 'overview'],
    queryFn: () =>
      api<{ users: number; lockedUsers: number; lessons: number; plans: number; storageBytes: number; pendingInvites: number; email: boolean }>('GET', '/api/admin/overview'),
  });
export const useAdminUsers = () => useQuery({ queryKey: ['admin', 'users'], queryFn: () => api<{ users: AdminUser[] }>('GET', '/api/admin/users').then((r) => r.users) });
export const useAdminInvites = () => useQuery({ queryKey: ['admin', 'invites'], queryFn: () => api<{ invites: Invite[] }>('GET', '/api/admin/invites').then((r) => r.invites) });
export const useAdminSettings = () => useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api<AdminSettings>('GET', '/api/admin/settings') });

export function useAudit(filters: { userId?: string; action?: string }) {
  return useInfiniteQuery({
    queryKey: ['admin', 'audit', filters],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams();
      if (filters.userId) p.set('userId', filters.userId);
      if (filters.action) p.set('action', filters.action);
      if (pageParam) p.set('before', String(pageParam));
      return api<{ entries: AuditEntry[]; next: number | null }>('GET', `/api/admin/audit?${p}`);
    },
    getNextPageParam: (last) => last.next ?? undefined,
  });
}

export function useAdminActions() {
  const qc = useQueryClient();
  const done = () => {
    qc.invalidateQueries({ queryKey: ['admin'] });
    qc.invalidateQueries({ queryKey: ['config'] });
    qc.invalidateQueries({ queryKey: ['auth-status'] });
  };
  return {
    createUser: useMutation({
      mutationFn: (b: { email: string; name: string; role: 'admin' | 'teacher'; sendEmail: boolean }) =>
        api<{ id: string; setPasswordUrl: string; emailed: boolean }>('POST', '/api/admin/users', b),
      onSuccess: done,
    }),
    updateUser: useMutation({
      mutationFn: (b: { id: string; role?: 'admin' | 'teacher'; status?: 'active' | 'locked'; quotaMb?: number; name?: string }) => {
        const { id, ...rest } = b;
        return api('PATCH', `/api/admin/users/${id}`, rest);
      },
      onSuccess: done,
    }),
    resetLink: useMutation({
      mutationFn: (b: { id: string; sendEmail: boolean }) => api<{ url: string; emailed: boolean }>('POST', `/api/admin/users/${b.id}/reset-link`, { sendEmail: b.sendEmail }),
      onSuccess: done,
    }),
    invite: useMutation({
      mutationFn: (b: { email?: string; role: 'admin' | 'teacher'; sendEmail: boolean }) => api<{ url: string; emailed: boolean }>('POST', '/api/admin/invites', b),
      onSuccess: done,
    }),
    revokeInvite: useMutation({ mutationFn: (id: string) => api('DELETE', `/api/admin/invites/${id}`), onSuccess: done }),
    settings: useMutation({ mutationFn: (b: Partial<Pick<AdminSettings, 'registrationMode' | 'schoolLibrary'>>) => api('PUT', '/api/admin/settings', b), onSuccess: done }),
    taxonomy: useMutation({
      mutationFn: (b: { levels: { name: string; from?: string }[]; skills: { name: string; from?: string }[] }) =>
        api<{ renamed: number; removed: number }>('PUT', '/api/admin/taxonomy', b),
      onSuccess: () => {
        done();
        qc.invalidateQueries({ queryKey: ['lessons'] });
      },
    }),
  };
}
