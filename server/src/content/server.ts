import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import Fastify from 'fastify';
import type { Ctx } from '../app.js';
import type { Manifest } from '../storage/blobs.js';
import { verifyContentToken } from './token.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE_JS = fs.readFileSync(path.join(here, 'bridge.js'));
// Loaded by the bridge on demand (only when the app asks for a thumbnail), from this origin so the CSP allows it.
const require = createRequire(import.meta.url);
const SCREENSHOT_JS = fs.readFileSync(path.join(path.dirname(require.resolve('modern-screenshot')), 'index.js'));
const PREVIEW_HTML = `<!DOCTYPE html><html><head><meta charset="utf-8"><script src="/_cd/bridge.js"></script><script>
window.addEventListener('message', function onMsg(e) {
  if (e.source !== window.parent || !e.data || e.data.__classdeck !== 1 || e.data.type !== 'render') return;
  window.removeEventListener('message', onMsg);
  document.open();
  document.write(String(e.data.html));
  document.close();
});
window.parent.postMessage({ __classdeck: 1, type: 'preview-ready' }, '*');
</script></head><body></body></html>`;

const SANDBOX ='sandbox allow-scripts allow-forms allow-popups allow-modals';

export function contentCsp(ctx: Ctx) {
  const cdn = ctx.cfg.cdnAllowlist.join(' ');
  const connect = ctx.cfg.connectAllowlist.join(' ');
  return [
    `default-src 'self' ${cdn}`,
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: ${cdn}`,
    `style-src 'self' 'unsafe-inline' ${cdn}`,
    `img-src 'self' data: blob: ${cdn}`,
    `media-src 'self' data: blob: ${cdn}`,
    `font-src 'self' data: ${cdn}`,
    `connect-src 'self' data: blob: ${connect}`,
    `worker-src 'self' blob:`,
    `frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'none'`,
    `frame-ancestors ${ctx.cfg.appOrigin}`,
    SANDBOX,
  ].join('; ');
}

/** Inserts the bridge script as early as possible without pushing the page into quirks mode. */
export function injectBridge(html: string) {
  const tag = '<script src="/_cd/bridge.js"></script>';
  for (const re of [/<head(\s[^>]*)?>/i, /<html(\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const m = re.exec(html);
    if (m) return html.slice(0, m.index + m[0].length) + tag + html.slice(m.index + m[0].length);
  }
  return tag + html;
}

/**
 * The content server: a separate Fastify instance on its own port/origin.
 * It has no cookie parsing, no API routes and no knowledge of users — only signed URLs.
 */
export function buildContentServer(ctx: Ctx) {
  const app = Fastify({ logger: ctx.logger, trustProxy: ctx.cfg.trustProxy as boolean });
  const csp = contentCsp(ctx);
  const versionStmt = ctx.db.prepare(
    `SELECT v.manifest FROM lesson_versions v JOIN lessons l ON l.id = v.lesson_id
     JOIN users u ON u.id = l.owner_id
     WHERE v.id = ? AND u.status = 'active' AND l.deleted_at IS NULL`,
  );

  app.addHook('onSend', async (_req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cross-Origin-Resource-Policy', 'cross-origin');
    // Lessons run in opaque-origin sandboxes; module scripts, fonts and fetch() of their own files need CORS.
    // No credentials are ever involved, so a wildcard is safe here.
    reply.header('Access-Control-Allow-Origin', '*');
  });

  app.get('/_cd/bridge.js', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=300');
    return reply.type('text/javascript; charset=utf-8').send(BRIDGE_JS);
  });

  // Live preview of unsaved code: the editor loads this page fresh for each render and posts the HTML in.
  // It runs under the same sandbox CSP as saved lessons, and frame-ancestors limits who can drive it.
  app.get('/_cd/preview', async (_req, reply) => {
    reply.header('Content-Security-Policy', csp);
    reply.header('Cache-Control', 'no-store');
    return reply.type('text/html; charset=utf-8').send(PREVIEW_HTML);
  });

  app.get('/_cd/screenshot.js', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=86400');
    return reply.type('text/javascript; charset=utf-8').send(SCREENSHOT_JS);
  });

  app.get('/healthz', async () => ({ ok: true }));

  app.get<{ Params: { token: string; '*': string } }>('/v/:token/*', async (req, reply) => {
    const versionId = verifyContentToken(ctx.cfg.contentSecret, req.params.token);
    if (!versionId) return reply.code(404).type('text/plain').send('This lesson link has expired. Please reopen it from ClassDeck.');
    const row = versionStmt.get(versionId) as { manifest: string } | undefined;
    if (!row) return reply.code(404).type('text/plain').send('Not found');
    const manifest = JSON.parse(row.manifest) as Manifest;

    let rel: string;
    try {
      rel = decodeURIComponent(req.params['*'] || manifest.entry);
    } catch {
      return reply.code(400).send('Bad path');
    }
    if (rel.endsWith('/')) rel += 'index.html';
    const file = Object.hasOwn(manifest.files, rel) ? manifest.files[rel] : undefined;
    if (!file) return reply.code(404).type('text/plain').send('Not found');

    reply.header('Cache-Control', 'private, max-age=3600');
    reply.header('Content-Security-Policy', csp);
    reply.type(file.t);
    if (file.t.startsWith('text/html')) {
      return reply.send(injectBridge(ctx.blobs.read(file.h).toString('utf8')));
    }
    return reply.send(ctx.blobs.stream(file.h));
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).type('text/plain').send('Not found'));
  return app;
}
