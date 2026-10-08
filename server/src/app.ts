import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import { openDb, type DB } from './db/index.js';
import { BlobStore } from './storage/blobs.js';
import { loadSession, type Session } from './auth/sessions.js';
import authRoutes from './auth/routes.js';
import lessonRoutes from './lessons/routes.js';
import libraryRoutes from './lessons/library.js';
import playlistRoutes from './playlists/routes.js';
import sharingRoutes, { redactTokens } from './sharing/routes.js';
import adminRoutes from './admin/routes.js';
import { schoolLibraryEnabled, taxonomy } from './lib/settings.js';
import { buildContentServer } from './content/server.js';
import { HttpError } from './lib/errors.js';
import { createMailer, type Mailer } from './mail/mailer.js';

export interface Ctx {
  cfg: Config;
  db: DB;
  blobs: BlobStore;
  mailer: Mailer;
  logger: FastifyBaseLogger | boolean | { level: string };
}

declare module 'fastify' {
  interface FastifyRequest {
    session: Session | null;
  }
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// Endpoints that run before a session (and therefore a CSRF token) exists. They still require a same-origin Origin header.
const CSRF_EXEMPT = new Set(['/api/auth/login', '/api/auth/register', '/api/auth/forgot', '/api/auth/reset']);

export function createContext(cfg: Config, opts: { dbFile?: string; logger?: Ctx['logger']; mailer?: Mailer } = {}): Ctx {
  const db = openDb(opts.dbFile ?? path.join(cfg.dataDir, 'classdeck.db'));
  return {
    cfg,
    db,
    blobs: new BlobStore(db, path.join(cfg.dataDir, 'blobs')),
    mailer: opts.mailer ?? createMailer(cfg, console),
    logger: opts.logger ?? { level: cfg.logLevel },
  };
}

/** Request logs without secrets: public-link tokens in URLs are replaced by [token]. */
export function loggerOptions(ctx: Ctx) {
  if (!ctx.logger || typeof ctx.logger !== 'object' || 'child' in ctx.logger) return ctx.logger;
  return {
    ...ctx.logger,
    serializers: {
      req: (req: { method: string; url: string; host?: string; ip?: string }) => ({ method: req.method, url: redactTokens(req.url), host: req.host, remoteAddress: req.ip }),
    },
  };
}

export async function buildApp(ctx: Ctx): Promise<FastifyInstance> {
  const { cfg, db } = ctx;
  const app = Fastify({ logger: loggerOptions(ctx), trustProxy: cfg.trustProxy as boolean, bodyLimit: cfg.maxHtmlBytes + 64 * 1024 });

  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameSrc: [cfg.contentOrigin],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(cfg.secureCookies ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: cfg.secureCookies ? { maxAge: 15552000, includeSubDomains: false } : false,
    referrerPolicy: { policy: 'same-origin' },
  });
  // Permissions the presenter page needs; the lesson iframe gets only fullscreen/autoplay via its allow attribute.
  app.addHook('onSend', async (_req, reply) => {
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), screen-wake-lock=(self), fullscreen=(self)');
  });
  await app.register(rateLimit, { global: false });
  await app.register(multipart, { limits: { fileSize: cfg.maxUploadBytes, files: 1, fields: 10 } });

  app.decorateRequest('session', null);

  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    if (UNSAFE.has(req.method)) {
      // Origin check: blocks cross-site *and* same-site (e.g. the content subdomain) form/fetch posts.
      const origin = req.headers.origin;
      const sameOrigin = origin ? origin === cfg.appOrigin : req.headers['sec-fetch-site'] === 'same-origin';
      if (!sameOrigin) throw new HttpError(403, 'Request blocked (bad origin).', 'bad_origin');
    }
    req.session = loadSession(db, cfg, req);
    const path = req.url.split('?')[0];
    if (UNSAFE.has(req.method) && req.session && !CSRF_EXEMPT.has(path)) {
      if (req.headers['x-csrf-token'] !== req.session.csrfToken) {
        throw new HttpError(403, 'Your session expired. Please reload the page.', 'bad_csrf');
      }
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return reply.code(400).send({ error: first?.message ?? 'Invalid input.', code: 'invalid', issues: err.issues });
    }
    if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: err.message, code: err.code });
    const e = err as { statusCode?: number; message: string; code?: string };
    if (e.statusCode && e.statusCode < 500) {
      if (e.statusCode === 429) return reply.code(429).send({ error: 'Too many requests. Please slow down and try again shortly.', code: 'rate_limited' });
      if (e.code === 'FST_REQ_FILE_TOO_LARGE' || e.statusCode === 413) return reply.code(413).send({ error: 'This file is too large.', code: 'too_large' });
      return reply.code(e.statusCode).send({ error: e.message, code: e.code });
    }
    req.log.error(err);
    return reply.code(500).send({ error: 'Something went wrong on the server.', code: 'server_error' });
  });

  app.get('/api/healthz', async () => {
    db.prepare('SELECT 1').get();
    return { ok: true };
  });
  app.get('/api/config', async () => ({
    contentOrigin: cfg.contentOrigin,
    cdnAllowlist: cfg.cdnAllowlist,
    ...taxonomy(ctx),
    schoolLibrary: schoolLibraryEnabled(ctx),
    email: ctx.mailer.enabled,
  }));

  await app.register(authRoutes, ctx);
  await app.register(lessonRoutes, ctx);
  await app.register(libraryRoutes, ctx);
  await app.register(playlistRoutes, ctx);
  await app.register(sharingRoutes, ctx);
  await app.register(adminRoutes, ctx);

  app.all('/api/*', async (_req, reply) => reply.code(404).send({ error: 'Not found.', code: 'not_found' }));

  // Production: serve the built SPA with history-API fallback.
  if (cfg.webDist && fs.existsSync(path.join(cfg.webDist, 'index.html'))) {
    await app.register(fastifyStatic, { root: cfg.webDist, wildcard: false, index: false, maxAge: '1h' });
    const indexHtml = fs.readFileSync(path.join(cfg.webDist, 'index.html'));
    app.get('/*', async (req, reply) => {
      const rel = (req.params as { '*': string })['*'];
      if (rel.startsWith('assets/') || /\.[a-z0-9]+$/i.test(rel)) {
        return reply.sendFile(rel, { maxAge: rel.startsWith('assets/') ? 31536000000 : 3600000, immutable: rel.startsWith('assets/') });
      }
      reply.header('Cache-Control', 'no-cache');
      return reply.type('text/html; charset=utf-8').send(indexHtml);
    });
  }

  return app;
}

export { buildContentServer };
