import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { audit } from '../lib/audit.js';
import { badRequest, unauthorized } from '../lib/errors.js';
import { issueContentToken } from '../content/token.js';
import {
  addVersion,
  createLesson,
  currentManifest,
  guessTitle,
  readEntrySource,
  requireLessonAccess,
  singleFileManifest,
  type LessonRow,
} from './service.js';

const displayMode = z.enum(['responsive', 'fit', 'fill']);
const title = z.string().trim().min(1).max(200);

const createBody = z.object({
  title: title.optional(),
  description: z.string().max(5000).optional(),
  displayMode: displayMode.optional(),
  html: z.string().min(1, 'Please paste some HTML first.'),
});

const updateBody = z.object({
  title: title.optional(),
  description: z.string().max(5000).optional(),
  displayMode: displayMode.optional(),
  html: z.string().min(1).optional(),
});

const idParams = z.object({ id: z.string().regex(/^[0-9A-Z]{26}$/) });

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
});

export default async function lessonRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, cfg } = ctx;

  const assertHtmlSize = (html: string) => {
    if (Buffer.byteLength(html, 'utf8') > cfg.maxHtmlBytes) {
      throw badRequest(`This lesson is too large (limit ${Math.round(cfg.maxHtmlBytes / 1024 / 1024)} MB).`, 'too_large');
    }
  };

  app.get('/api/lessons', async (req) => {
    const u = user(req);
    const rows = db
      .prepare(
        `SELECT l.*, v.size FROM lessons l LEFT JOIN lesson_versions v ON v.id = l.current_version_id
         WHERE l.owner_id = ? AND l.deleted_at IS NULL ORDER BY l.updated_at DESC`,
      )
      .all(u.id) as (LessonRow & { size: number })[];
    return { lessons: rows.map(lessonDto) };
  });

  app.post('/api/lessons', async (req) => {
    const u = user(req);
    const body = createBody.parse(req.body);
    assertHtmlSize(body.html);
    const { manifest, size } = singleFileManifest(ctx, body.html);
    const id = createLesson(
      ctx,
      u.id,
      { title: body.title ?? guessTitle(body.html) ?? 'Untitled lesson', description: body.description, displayMode: body.displayMode },
      manifest,
      size,
    );
    audit(db, { actorId: u.id, action: 'lesson.create', target: id, ip: req.ip });
    return { id };
  });

  app.post('/api/lessons/upload', async (req) => {
    const u = user(req);
    const file = await req.file({ limits: { fileSize: cfg.maxHtmlBytes, files: 1 } });
    if (!file) throw badRequest('No file uploaded.');
    if (!/\.html?$/i.test(file.filename)) throw badRequest('Please choose an .html file.', 'bad_type');
    const buf = await file.toBuffer();
    if (file.file.truncated) throw badRequest('This file is too large.', 'too_large');
    const html = buf.toString('utf8');
    const fields = file.fields as Record<string, { value?: string } | undefined>;
    const fromName = file.filename.replace(/\.html?$/i, '').replace(/[-_]+/g, ' ').trim();
    const t = title.safeParse(fields.title?.value);
    const { manifest, size } = singleFileManifest(ctx, html);
    const id = createLesson(ctx, u.id, { title: t.success ? t.data : guessTitle(html) ?? (fromName || 'Untitled lesson') }, manifest, size);
    audit(db, { actorId: u.id, action: 'lesson.upload', target: id, ip: req.ip });
    return { id };
  });

  app.get('/api/lessons/:id', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const lesson = requireLessonAccess(ctx, u, id, 'view');
    const manifest = currentManifest(ctx, lesson);
    const size = Object.values(manifest.files).reduce((n, f) => n + f.s, 0);
    return {
      lesson: lessonDto({ ...lesson, size }),
      fileCount: Object.keys(manifest.files).length,
      canEdit: true,
      isOwner: lesson.owner_id === u.id,
    };
  });

  app.get('/api/lessons/:id/source', async (req) => {
    const u = user(req);
    const { id } = idParams.parse(req.params);
    const lesson = requireLessonAccess(ctx, u, id, 'edit');
    return { html: readEntrySource(ctx, currentManifest(ctx, lesson)) };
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
    db.prepare(
      'UPDATE lessons SET title = ?, description = ?, display_mode = ?, updated_at = ? WHERE id = ?',
    ).run(body.title ?? lesson.title, body.description ?? lesson.description, body.displayMode ?? lesson.display_mode, Date.now(), id);
    if (body.html !== undefined) {
      assertHtmlSize(body.html);
      const current = readEntrySource(ctx, currentManifest(ctx, lesson));
      if (current !== body.html) {
        const { manifest, size } = singleFileManifest(ctx, body.html);
        addVersion(ctx, id, u.id, manifest, size);
      }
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
}

export function viewInfo(ctx: Ctx, lesson: LessonRow) {
  const token = issueContentToken(ctx.cfg.contentSecret, lesson.current_version_id!);
  return {
    title: lesson.title,
    displayMode: lesson.display_mode,
    contentUrl: `${ctx.cfg.contentOrigin}/v/${token}/`,
  };
}
