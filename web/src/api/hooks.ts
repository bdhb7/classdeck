import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, setCsrfToken, ApiError, type Lesson, type User, type ViewInfo, type DisplayMode } from './client';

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

export const useLessons = () => useQuery({ queryKey: ['lessons'], queryFn: () => api<{ lessons: Lesson[] }>('GET', '/api/lessons').then((r) => r.lessons) });

export const useLesson = (id: string) =>
  useQuery({
    queryKey: ['lesson', id],
    queryFn: () => api<{ lesson: Lesson; fileCount: number; canEdit: boolean; isOwner: boolean }>('GET', `/api/lessons/${id}`),
  });

export const useLessonSource = (id: string) =>
  useQuery({ queryKey: ['lesson-source', id], queryFn: () => api<{ html: string | null }>('GET', `/api/lessons/${id}/source`).then((r) => r.html), staleTime: 0 });

export const useViewInfo = (id: string) =>
  useQuery({ queryKey: ['lesson-view', id], queryFn: () => api<ViewInfo>('GET', `/api/lessons/${id}/view`), staleTime: 60 * 60_000 });

export function useSaveLesson(id?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { title?: string; description?: string; displayMode?: DisplayMode; html?: string }) =>
      id ? api<{ ok: true }>('PUT', `/api/lessons/${id}`, body).then(() => ({ id })) : api<{ id: string }>('POST', '/api/lessons', body),
    onSuccess: ({ id: savedId }) => {
      qc.invalidateQueries({ queryKey: ['lessons'] });
      qc.invalidateQueries({ queryKey: ['lesson', savedId] });
      qc.invalidateQueries({ queryKey: ['lesson-source', savedId] });
      qc.invalidateQueries({ queryKey: ['lesson-view', savedId] });
    },
  });
}

export function useUploadLesson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return api<{ id: string }>('POST', '/api/lessons/upload', fd);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lessons'] }),
  });
}

export function useDeleteLesson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api('DELETE', `/api/lessons/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lessons'] }),
  });
}

export const useConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: () => api<{ contentOrigin: string; cdnAllowlist: string[] }>('GET', '/api/config'), staleTime: Infinity });
