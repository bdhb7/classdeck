import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  api,
  setCsrfToken,
  ApiError,
  type Draft,
  type Lesson,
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
  useQuery({ queryKey: ['auth-status'], queryFn: () => api<{ needsSetup: boolean; registrationOpen: boolean }>('GET', '/api/auth/status') });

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
  qc.invalidateQueries({ queryKey: ['lessons'] });
  qc.invalidateQueries({ queryKey: ['storage'] });
  if (!id) return;
  for (const k of ['lesson', 'lesson-source', 'lesson-view', 'versions', 'draft']) qc.invalidateQueries({ queryKey: [k, id] });
}

export const useLessons = () => useQuery({ queryKey: ['lessons'], queryFn: () => api<{ lessons: Lesson[] }>('GET', '/api/lessons').then((r) => r.lessons) });

export const useStorage = () => useQuery({ queryKey: ['storage'], queryFn: () => api<{ used: number; quota: number }>('GET', '/api/storage') });

export const useLesson = (id: string) => useQuery({ queryKey: ['lesson', id], queryFn: () => api<LessonInfo>('GET', `/api/lessons/${id}`) });

export const useLessonSource = (id: string) =>
  useQuery({ queryKey: ['lesson-source', id], queryFn: () => api<LessonSource>('GET', `/api/lessons/${id}/source`), staleTime: 0, gcTime: 0 });

export const useViewInfo = (id: string) =>
  useQuery({ queryKey: ['lesson-view', id], queryFn: () => api<ViewInfo>('GET', `/api/lessons/${id}/view`), staleTime: 60 * 60_000 });

export function useSaveLesson(id?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { title?: string; description?: string; displayMode?: DisplayMode; html?: string }) =>
      id ? api<{ ok: true }>('PUT', `/api/lessons/${id}`, body).then(() => ({ id })) : api<{ id: string }>('POST', '/api/lessons', body),
    onSuccess: ({ id: savedId }) => invalidateLesson(qc, savedId),
  });
}

/** Upload a new lesson (no id) or replace an existing lesson's content (with id). Accepts .html and .zip. */
export function useUploadLesson(id?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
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
  useQuery({ queryKey: ['config'], queryFn: () => api<{ contentOrigin: string; cdnAllowlist: string[] }>('GET', '/api/config'), staleTime: Infinity });
