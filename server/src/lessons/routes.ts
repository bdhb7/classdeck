import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound, unauthorized } from '../lib/errors.js';
import { issueContentToken } from '../content/token.js';
import { readLessonZip } from '../storage/zip.js';
import { ZipFile } from 'yazl';
import { MAX_TAG_LENGTH, MAX_TAGS } from './taxonomy.js';
import { taxonomy } from '../lib/settings.js';
import { requireFolder, withLabels } from './library.js';
import type { Manifest } from '../storage/blobs.js';
import {
  addVersion,
  assertQuota,
  createLesson,
  currentManifest,
  filesManifest,
  guessTitle,
  imageType,
  isMultiFile,
  quotaOf,
  readEntryHtml,
  reindexLesson,
  requireLessonAccess,
  setLabels,
  setCover,
  singleFileManifest,
  storageUsed,
  withEntryHtml,
  type LessonRow,
} from './service.js';

const displayMode = z.enum(['responsive', 'fit', 'fill']);
const title = z.string().trim().min(1).max(200);
const ULID = /^[0-9A-Z]{26}$/;

const createBody = z.object({
  title: title.optional(),
  description: z.string().max(5000).optional(),
  displayMode: displayMode.optional(),
  html: z.string().min(1, 'Please paste some HTML first.'),
  folderId: z.string().regex(ULID).nullish(),
});

const tagList = z
  .array(z.string())
  .max(100)
  .transform((tags) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of tags) {
      const t = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH);
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        out.push(t);
      }
    }
    return out;
  })
  .refine((t) => t.length <= MAX_TAGS, `At most ${MAX_TAGS} tags.`);

const updateBody = z.object({
  title: title.optional(),
  description: z.string().max(5000).optional(),
  displayMode: displayMode.optional(),
  html: z.string().min(1).optional(),
  // Checked against the admin-defined lists in the handler.
  levels: z.array(z.string()).max(100).optional(),
  skills: z.array(z.string()).max(100).optional(),
  tags: tagList.optional(),
  folderId: z.string().regex(ULID).nullable().optional(),
});

const idParams = z.object({ id: z.string().regex(ULID) });
const versionParams = z.object({ id: z.string().regex(ULID), vid: z.string().regex(ULID) });
const draftParams = z.object({ key: z.union([z.literal('new'), z.string().regex(ULID)]) });
const draftBody = z.object({ title: z.string().max(200).default(''), html: z.string(), displayMode: displayMode.default('responsive'), baseVersionId: z.string().regex(ULID).nullish() });
const autoCoverBody = z.object({ versionId: z.string().regex(ULID), dataUrl: z.string().max(2_000_000) });

const COVER_MAX = 1.5 * 1024 * 1024;

function user(req: FastifyRequest) {
  if (!req.session) throw unauthorized();
  return req.session.user;
}

export const lessonDto = (l: LessonRow & { size?: number }) => ({
  id: l.id,
  title: l.title,
  description: l.description,
  displayMode: l.display_mode,
  createdAt: l.created_at,
  updatedAt: l.updated_at,
  size: l.size,
  coverUrl: l.cover_hash ? `/api/lessons/${l.id}/cover?v=${l.cover_hash.slice(0, 16)}` : null,
});

export default async function lessonRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, cfg } = ctx;
  const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

  const assertHtmlSize = (html: string) => {
    if (Buffer.byteLength(html, 'utf8') > cfg.maxHtmlBytes) throw badRequest(`This lesson is too large (limit ${mb(cfg.maxHtmlBytes)}).`, 'too_large');
  };

  /** Reads one uploaded .html or .zip (plus optional "title" field) into a manifest. */
  async function readUpload(req: FastifyRequest, userId: string) {
    const file = await req.file({ limits: { fileSize: cfg.maxUploadBytes, files: 1 } });
    if (!file) throw badRequest('No file uploaded.');
    const isZip = /\.zip$/i.test(file.filename);
    const isHtml = /\.html?$/i.test(file.filename);
    if (!isZip && !isHtml) {
      file.file.resume();
      throw badRequest('Please choose an .html or .zip file.', 'bad_type');
    }
    const buf = await file.toBuffer();
    if (file.file.truncated) throw badRequest(`This file is too large (limit ${mb(cfg.maxUploadBytes)}).`, 'too_large');
    const fields = file.fields as Record<string, { value?: string } | undefined>;
    const givenTitle = title.safeParse(fields.title?.value);
    const folder = z.string().regex(ULID).safeParse(fields.folderId?.value);
    const fromName = file.filename.replace(/\.(html?|zip)$/i, '').replace(/[-_]+/g, ' ').trim();

    let built: { manifest: Manifest; size: number };
    let skipped: string[] = [];
    if (isZip) {
      const zip = await readLessonZip(buf, {
        maxEntries: cfg.zipMaxEntries,
        maxTotalBytes: cfg.zipMaxUnpackedBytes,
        maxFileBytes: cfg.maxUploadBytes,
        maxRatio: 200,
      });
      assertQuota(ctx, userId, [...zip.files.values()].reduce((n, b) => n + b.length, 0));
      built = filesManifest(ctx, zip.files, zip.entry);
      skipped = zip.skipped;
    } else {
      if (buf.length > cfg.maxHtmlBytes) throw badRequest(`This lesson is too large (limit ${mb(cfg.maxHtmlBytes)}).`, 'too_large');
      assertQuota(ctx, userId, buf.length);
      built = singleFileManifest(ctx, buf.toString('utf8'));
    }
    const html = readEntryHtml(ctx, built.manifest);
    return {
      ...built,
      skipped,
      title: givenTitle.success ? givenTitle.data : (guessTitle(html) ?? (fromName || 'Untitled lesson')),
      folderId: folder.success ? folder.data : null,
    };
  }

  app.get('/api/storage', async (req) => {
    const u = user(req);
    return { used: storageUsed(ctx, u.id), quota: quotaOf(ctx, u.id) };
  });

  app.post('/api/lessons', async (req) => {
    const u = user(req);
    const body = createBody.parse(req.body);
    assertHtmlSize(body.html);
    assertQuota(ctx, u.id, Buffer.byteLength(body.html));
    const { manifest, size } = singleFileManifest(ctx, body.html);
    if (body.folderId) requireFolder(ctx, u.id, body.folderId);
    const id = createLesson(
      ctx,
      u.id,
      { title: body.title ?? guessTitle(body.html) ?? 'Untitled lesson', description: body.description, displayMode: body.displayMode },
      manifest,
      size,
    );
    if (body.folderId) db.prepare('UPDATE lessons SET folder_id = ? WHERE id = ?').run(body.folderId, id);
    db.prepare("DELETE FROM lesson_drafts WHERE user_id = ? AND draft_key = 'new'").run(u.id);
    audit(db, { actorId: u.id, action: 'lesson.create', target: id, ip: req.ip });
    return { id };
  });

  app.post('/api/lessons/upload', async (req) => {
    const u = user(req);
    const up = await readUpload(req, u.id);
    if (up.folderId) requireFolder(ctx, u.id, up.folderId);
    const id = createLesson(ctx, u.id, { title: up.title }, up.manifest, up.size);
    if (up.folderId) db.prepare('UPDATE lessons SET folder_id = ? WHERE id = ?').run(up.folderId, id);
    audit(db, { actorId: u.id, action: 'lesson.upload', target: id, ip: req.ip, details: { files: Object.keys(up.manifest.files).length } });
    return { id, skipped: up.skipped };
  });

  app.post('/api/lessons/:id/upload', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    requireLessonAccess(ctx, u, id, 'edit');
    const up = await readUpload(req, u.id);
    addVersion(ctx, id, u.id, up.manifest, up.size);
    db.prepare('DELETE FROM lesson_drafts WHERE user_id = ? AND draft_key = ?').run(u.id, id);
    audit(db, { actorId: u.id, action: 'lesson.replace', target: id, ip: req.ip });
    return { id, skipped: up.skipped };
  });

  app.get('/api/lessons/:id', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const lesson = requireLessonAccess(ctx, u, id, 'view');
    const manifest = currentManifest(ctx, lesson);
    const size = Object.values(manifest.files).reduce((n, f) => n + f.s, 0);
    const dto = withLabels(ctx, u, [{ ...lesson, size }])[0];
    const canEdit = dto.permission === 'owner' || dto.permission === 'edit';
    return {
      lesson: dto,
      fileCount: Object.keys(manifest.files).length,
      currentVersionId: lesson.current_version_id,
      // The client captures a thumbnail when the automatic cover is missing or out of date.
      coverNeedsCapture: canEdit && !lesson.cover_custom && lesson.cover_version_id !== lesson.current_version_id,
      coverCustom: Boolean(lesson.cover_custom),
      canEdit,
      isOwner: dto.permission === 'owner',
    };
  });

  app.get('/api/lessons/:id/source', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const lesson = requireLessonAccess(ctx, u, id, 'edit');
    const manifest = currentManifest(ctx, lesson);
    const multi = isMultiFile(manifest);
    return {
      html: readEntryHtml(ctx, manifest),
      versionId: lesson.current_version_id,
      // Multi-file lessons preview their draft against the saved assets (images, css…) via <base href>.
      assetBaseUrl: multi ? contentUrl(ctx, lesson.current_version_id!) + dirOf(manifest.entry) : null,
      files: multi ? Object.keys(manifest.files).sort() : undefined,
    };
  });

  // The lesson's current files as a .zip, folders included, ready to re-upload or keep as a backup.
  app.get('/api/lessons/:id/download', async (req, reply) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const lesson = requireLessonAccess(ctx, u, id, 'edit');
    const manifest = currentManifest(ctx, lesson);
    const zip = new ZipFile();
    const mtime = new Date(lesson.updated_at);
    for (const [path, f] of Object.entries(manifest.files).sort(([a], [b]) => a.localeCompare(b))) {
      zip.addFile(ctx.blobs.pathFor(f.h), path, { mtime, compress: isCompressible(f.t) });
    }
    zip.end();
    audit(db, { actorId: u.id, action: 'lesson.download', target: id, ip: req.ip });
    const name = downloadName(lesson.title);
    return reply
      .type('application/zip')
      .header('cache-control', 'no-store')
      .header('content-disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`)
      .send(zip.outputStream);
  });

  app.get('/api/lessons/:id/view', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const lesson = requireLessonAccess(ctx, u, id, 'view');
    return viewInfo(ctx, lesson);
  });

  app.put('/api/lessons/:id', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const body = updateBody.parse(req.body);
    const lesson = requireLessonAccess(ctx, u, id, 'edit');
    const tax = taxonomy(ctx);
    const unknownLevel = body.levels?.find((l) => !tax.levels.includes(l));
    if (unknownLevel) throw badRequest(`Unknown level “${unknownLevel}”.`, 'invalid');
    const unknownSkill = body.skills?.find((x) => !tax.skills.includes(x));
    if (unknownSkill) throw badRequest(`Unknown skill “${unknownSkill}”.`, 'invalid');
    if (body.folderId) requireFolder(ctx, lesson.owner_id === u.id ? u.id : '', body.folderId);
    db.transaction(() => {
      db.prepare('UPDATE lessons SET title = ?, description = ?, display_mode = ?, folder_id = ?, updated_at = ? WHERE id = ?').run(
        body.title ?? lesson.title,
        body.description ?? lesson.description,
        body.displayMode ?? lesson.display_mode,
        body.folderId === undefined ? lesson.folder_id : body.folderId,
        Date.now(),
        id,
      );
      if (body.levels || body.skills || body.tags) setLabels(ctx, id, { levels: body.levels, skills: body.skills, tags: body.tags });
      else if (body.title !== undefined || body.description !== undefined) reindexLesson(ctx, id);
    })();
    if (body.html !== undefined) {
      assertHtmlSize(body.html);
      const manifest = currentManifest(ctx, lesson);
      if (readEntryHtml(ctx, manifest) !== body.html) {
        assertQuota(ctx, u.id, Buffer.byteLength(body.html));
        const next = withEntryHtml(ctx, manifest, body.html);
        addVersion(ctx, id, u.id, next.manifest, next.size);
      }
      db.prepare('DELETE FROM lesson_drafts WHERE user_id = ? AND draft_key = ?').run(u.id, id);
    }
    return { ok: true };
  });

  app.delete('/api/lessons/:id', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    requireLessonAccess(ctx, u, id, 'owner');
    db.prepare('UPDATE lessons SET deleted_at = ? WHERE id = ?').run(Date.now(), id);
    audit(db, { actorId: u.id, action: 'lesson.delete', target: id, ip: req.ip });
    return { ok: true };
  });

  // ---- versions ----

  app.get('/api/lessons/:id/versions', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const lesson = requireLessonAccess(ctx, u, id, 'edit');
    const rows = db
      .prepare(
        `SELECT v.id, v.n, v.size, v.created_at, v.manifest, u.name AS author FROM lesson_versions v
         LEFT JOIN users u ON u.id = v.created_by WHERE v.lesson_id = ? ORDER BY v.n DESC`,
      )
      .all(id) as { id: string; n: number; size: number; created_at: number; manifest: string; author: string | null }[];
    return {
      keep: cfg.versionKeep,
      versions: rows.map((r) => ({
        id: r.id,
        n: r.n,
        size: r.size,
        createdAt: r.created_at,
        author: r.author,
        fileCount: Object.keys((JSON.parse(r.manifest) as Manifest).files).length,
        isCurrent: r.id === lesson.current_version_id,
      })),
    };
  });

  app.get('/api/lessons/:id/versions/:vid/view', async (req) => {
    const u = user(req);
    const { id, vid } = versionParams.parse(req.params);
    requireLessonAccess(ctx, u, id, 'edit');
    if (!db.prepare('SELECT 1 FROM lesson_versions WHERE id = ? AND lesson_id = ?').get(vid, id)) throw notFound('Version not found.');
    return { contentUrl: contentUrl(ctx, vid) };
  });

  app.post('/api/lessons/:id/versions/:vid/restore', async (req) => {
    const u = user(req);
    const { id, vid } = versionParams.parse(req.params);
    const lesson = requireLessonAccess(ctx, u, id, 'edit');
    const row = db.prepare('SELECT manifest, size, n FROM lesson_versions WHERE id = ? AND lesson_id = ?').get(vid, id) as
      | { manifest: string; size: number; n: number }
      | undefined;
    if (!row) throw notFound('Version not found.');
    if (vid === lesson.current_version_id) return { ok: true };
    // Restoring adds a new version on top, so the restore itself can be undone.
    addVersion(ctx, id, u.id, JSON.parse(row.manifest), row.size);
    audit(db, { actorId: u.id, action: 'lesson.restore_version', target: id, ip: req.ip, details: { n: row.n } });
    return { ok: true };
  });

  // ---- cover image ----

  app.get('/api/lessons/:id/cover', async (req, reply) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const lesson = requireLessonAccess(ctx, u, id, 'view');
    if (!lesson.cover_hash || !lesson.cover_type) throw notFound();
    reply.header('Cache-Control', 'private, max-age=31536000, immutable');
    reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
    return reply.type(lesson.cover_type).send(ctx.blobs.read(lesson.cover_hash));
  });

  app.post('/api/lessons/:id/cover', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const lesson = requireLessonAccess(ctx, u, id, 'edit');
    const file = await req.file({ limits: { fileSize: COVER_MAX * 2, files: 1 } });
    if (!file) throw badRequest('No image uploaded.');
    const buf = await file.toBuffer();
    if (file.file.truncated || buf.length > COVER_MAX * 2) throw badRequest('This image is too large (limit 3 MB).', 'too_large');
    const type = imageType(buf);
    if (!type) throw badRequest('Please choose a PNG, JPEG or WebP image.', 'bad_type');
    assertQuota(ctx, u.id, buf.length);
    setCover(ctx, id, buf, type, true, lesson.current_version_id);
    return { ok: true };
  });

  app.post('/api/lessons/:id/cover/auto', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const body = autoCoverBody.parse(req.body);
    const lesson = requireLessonAccess(ctx, u, id, 'edit');
    if (lesson.cover_custom) return { ok: true, ignored: true };
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(body.dataUrl);
    if (!m) throw badRequest('Invalid image.');
    const buf = Buffer.from(m[2], 'base64');
    const type = imageType(buf);
    if (!type || buf.length > COVER_MAX) throw badRequest('Invalid image.');
    setCover(ctx, id, buf, type, false, body.versionId);
    return { ok: true };
  });

  app.delete('/api/lessons/:id/cover', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    requireLessonAccess(ctx, u, id, 'edit');
    db.prepare('UPDATE lessons SET cover_hash = NULL, cover_type = NULL, cover_custom = 0, cover_version_id = NULL WHERE id = ?').run(id);
    return { ok: true };
  });

  // ---- autosaved drafts ----

  const checkDraftKey = (req: FastifyRequest) => {
    const u = user(req);
    const { key } = draftParams.parse(req.params);
    if (key !== 'new') requireLessonAccess(ctx, u, key, 'edit');
    return { u, key };
  };

  app.get('/api/drafts/:key', async (req) => {
    const { u, key } = checkDraftKey(req);
    const d = db.prepare('SELECT title, html, display_mode, base_version_id, updated_at FROM lesson_drafts WHERE user_id = ? AND draft_key = ?').get(u.id, key) as
      | { title: string; html: string; display_mode: string; base_version_id: string | null; updated_at: number }
      | undefined;
    return {
      draft: d ? { title: d.title, html: d.html, displayMode: d.display_mode, baseVersionId: d.base_version_id, updatedAt: d.updated_at } : null,
    };
  });

  app.put('/api/drafts/:key', async (req) => {
    const { u, key } = checkDraftKey(req);
    const body = draftBody.parse(req.body);
    assertHtmlSize(body.html);
    const now = Date.now();
    db.prepare(
      `INSERT INTO lesson_drafts (user_id, draft_key, title, html, display_mode, base_version_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, draft_key) DO UPDATE SET title = excluded.title, html = excluded.html, display_mode = excluded.display_mode,
         base_version_id = excluded.base_version_id, updated_at = excluded.updated_at`,
    ).run(u.id, key, body.title, body.html, body.displayMode, body.baseVersionId ?? null, now);
    return { ok: true, savedAt: now };
  });

  app.delete('/api/drafts/:key', async (req) => {
    const { u, key } = checkDraftKey(req);
    db.prepare('DELETE FROM lesson_drafts WHERE user_id = ? AND draft_key = ?').run(u.id, key);
    return { ok: true };
  });
}

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');

function contentUrl(ctx: Ctx, versionId: string) {
  return `${ctx.cfg.contentOrigin}/v/${issueContentToken(ctx.cfg.contentSecret, versionId)}/`;
}

export function viewInfo(ctx: Ctx, lesson: LessonRow) {
  return {
    title: lesson.title,
    displayMode: lesson.display_mode,
    versionId: lesson.current_version_id,
    contentUrl: contentUrl(ctx, lesson.current_version_id!),
  };
}

/** Images, audio and video are already compressed; deflating them again only costs time. */
function isCompressible(mime: string) {
  return !/^(image|audio|video|font)\//.test(mime) || mime === 'image/svg+xml';
}

/** A safe file name for the downloaded zip, based on the lesson title. */
export function downloadName(title: string) {
  const base = title
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 100)
    .trim();
  return `${base || 'lesson'}.zip`;
}
