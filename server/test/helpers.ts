import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { loadConfig } from '../src/config.js';
import { buildApp, buildContentServer, createContext, type Ctx } from '../src/app.js';
import type { Mail, Mailer } from '../src/mail/mailer.js';

/** Captures emails instead of sending them. */
export class FakeMailer implements Mailer {
  enabled = true;
  sent: Mail[] = [];
  send(m: Mail) {
    this.sent.push(m);
  }
}

export const APP = 'http://app.test';
export const CONTENT = 'http://content.test';

export async function setup(env: Record<string, string> = {}, opts: { logger?: Ctx['logger'] } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'classdeck-test-'));
  const cfg = loadConfig({ NODE_ENV: 'test', APP_URL: APP, CONTENT_URL: CONTENT, DATA_DIR: dataDir, SEED_SAMPLES: 'false', EMAIL_VERIFICATION: 'false', ...env });
  const mailer = new FakeMailer();
  const ctx = createContext(cfg, { logger: opts.logger ?? false, mailer });
  const app = await buildApp(ctx);
  const content = buildContentServer(ctx);
  return {
    ctx,
    mailer,
    app,
    content,
    async close() {
      await app.close();
      await content.close();
      ctx.db.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** A browser-like client: keeps the session cookie and sends Origin + CSRF headers. */
export class Client {
  cookie = '';
  csrf = '';
  constructor(private app: FastifyInstance) {}

  async req(method: string, url: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<LightMyRequestResponse> {
    const headers: Record<string, string> = { origin: APP, ...extraHeaders };
    if (this.cookie) headers.cookie = this.cookie;
    if (this.csrf && method !== 'GET') headers['x-csrf-token'] = this.csrf;
    const res = await this.app.inject({ method: method as 'GET', url, payload: body as object, headers });
    const set = res.headers['set-cookie'];
    for (const c of Array.isArray(set) ? set : set ? [set] : []) {
      const [pair] = c.split(';');
      if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c)) this.cookie = '';
      else this.cookie = pair;
    }
    return res;
  }

  async register(email: string, password = 'correct horse battery', name = 'Teacher') {
    const res = await this.req('POST', '/api/auth/register', { email, password, name });
    if (res.statusCode === 200) await this.refreshCsrf();
    return res;
  }

  async login(email: string, password = 'correct horse battery') {
    const res = await this.req('POST', '/api/auth/login', { email, password });
    if (res.statusCode === 200) await this.refreshCsrf();
    return res;
  }

  /** multipart/form-data upload of one file (plus optional text fields, sent first like a browser form). */
  async upload(url: string, filename: string, data: Buffer | string, fields: Record<string, string> = {}) {
    const boundary = '----classdeck' + Math.random().toString(16).slice(2);
    const parts: Buffer[] = [];
    for (const [k, v] of Object.entries(fields)) {
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
    }
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`));
    parts.push(Buffer.isBuffer(data) ? data : Buffer.from(data));
    parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
    return this.app.inject({
      method: 'POST',
      url,
      payload: Buffer.concat(parts),
      headers: { cookie: this.cookie, origin: APP, 'x-csrf-token': this.csrf, 'content-type': `multipart/form-data; boundary=${boundary}` },
    });
  }

  async refreshCsrf() {
    const me = await this.req('GET', '/api/auth/me');
    this.csrf = me.json().csrfToken;
  }
}

export type { Ctx };
