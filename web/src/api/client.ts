let csrfToken = '';
export const setCsrfToken = (t: string) => {
  csrfToken = t;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken;
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your internet connection.');
  }
  const data = res.headers.get('content-type')?.includes('application/json') ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status}).`, data?.code);
  return data as T;
}

export type DisplayMode = 'responsive' | 'fit' | 'fill';

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'teacher';
  avatarUrl: string | null;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'teacher';
  status: 'active' | 'locked';
  quotaBytes: number;
  usedBytes: number;
  lessons: number;
  createdAt: number;
  lastLoginAt: number | null;
  avatarUrl: string | null;
}

export interface Invite {
  id: string;
  email: string | null;
  role: 'admin' | 'teacher';
  createdBy: string | null;
  createdAt: number;
  expiresAt: number;
  status: 'pending' | 'used' | 'expired';
}

export interface AuditEntry {
  id: number;
  at: number;
  action: string;
  target: string | null;
  ip: string | null;
  details: Record<string, unknown> | null;
  actor_name: string | null;
  actor_email: string | null;
}

export interface AdminSettings {
  registrationMode: 'open' | 'invite';
  schoolLibrary: boolean;
  levels: string[];
  skills: string[];
}

export interface Lesson {
  id: string;
  title: string;
  description: string;
  displayMode: DisplayMode;
  createdAt: number;
  updatedAt: number;
  size?: number;
  coverUrl: string | null;
  levels: string[];
  skills: string[];
  tags: string[];
  favorite: boolean;
  folderId: string | null;
  permission: 'owner' | 'edit' | 'view';
  owner: { id: string; name: string } | null;
  schoolShared: boolean;
}

export interface Folder {
  id: string;
  parentId: string | null;
  name: string;
  lessonCount: number;
}

export interface TrashedLesson extends Pick<Lesson, 'id' | 'title' | 'description' | 'displayMode' | 'createdAt' | 'updatedAt' | 'size' | 'coverUrl'> {
  deletedAt: number;
  purgeAt: number;
}

export interface LessonFilters {
  scope?: 'mine' | 'shared' | 'school';
  q?: string;
  folder?: string;
  level?: string;
  skill?: string;
  tag?: string;
  favorite?: boolean;
  sort?: 'updated' | 'created' | 'title' | 'relevance';
}

export interface LessonMeta {
  title?: string;
  description?: string;
  displayMode?: DisplayMode;
  html?: string;
  levels?: string[];
  skills?: string[];
  tags?: string[];
  folderId?: string | null;
}

export interface LessonInfo {
  lesson: Lesson;
  fileCount: number;
  currentVersionId: string;
  coverNeedsCapture: boolean;
  coverCustom: boolean;
  canEdit: boolean;
  isOwner: boolean;
}

export interface LessonSource {
  html: string;
  versionId: string;
  assetBaseUrl: string | null;
  files?: string[];
}

export interface Draft {
  title: string;
  html: string;
  displayMode: DisplayMode;
  baseVersionId: string | null;
  updatedAt: number;
}

export interface Version {
  id: string;
  n: number;
  size: number;
  createdAt: number;
  author: string | null;
  fileCount: number;
  isCurrent: boolean;
}

export interface ViewInfo {
  title: string;
  displayMode: DisplayMode;
  versionId: string;
  contentUrl: string;
}

export interface PlaylistSummary {
  id: string;
  title: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  itemCount: number;
  covers: { lessonId: string; url: string | null }[];
}

export interface PlaylistItem {
  id: string;
  lessonId: string;
  note: string;
  status: 'ok' | 'trashed' | 'unavailable';
  lesson: Lesson | null;
}

export interface PlaylistDetail {
  playlist: Omit<PlaylistSummary, 'itemCount' | 'covers'>;
  canEdit: boolean;
  items: PlaylistItem[];
}

export interface PresentItem extends ViewInfo {
  itemId: string;
  lessonId: string;
  note: string;
}

export interface PublicLink {
  url: string;
  createdAt: number;
  expiresAt: number | null;
}

export interface SharePerson {
  userId: string;
  name: string;
  email: string;
  permission: 'view' | 'edit';
  sharedAt: number;
}

export interface ShareInfo {
  people: SharePerson[];
  link: PublicLink | null;
  schoolLibrary: boolean;
  schoolShared: boolean;
}

export interface Notification {
  id: string;
  kind: 'lesson_shared' | string;
  data: { lessonId?: string; title?: string; by?: string; permission?: string };
  createdAt: number;
  read: boolean;
}

export interface PublicView {
  kind: 'lesson' | 'playlist';
  title: string;
  expiresAt: number | null;
  items: (ViewInfo & { itemId: string; lessonId: string })[];
}
