import path from 'node:path';
import { z } from 'zod';

const DEFAULT_CDNS = [
  'https://cdn.jsdelivr.net',
  'https://cdnjs.cloudflare.com',
  'https://unpkg.com',
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
  'https://cdn.tailwindcss.com',
  'https://code.jquery.com',
];

const csv = (v: string | undefined) =>
  (v ?? '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  CONTENT_URL: z.string().url().default('http://127.0.0.1:3001'),
  HOST: z.string().default('0.0.0.0'),
  APP_PORT: z.coerce.number().int().default(3000),
  CONTENT_PORT: z.coerce.number().int().default(3001),
  DATA_DIR: z.string().default('./data'),
  WEB_DIST: z.string().optional(),
  SESSION_SECRET: z.string().min(32).optional(),
  CONTENT_SIGNING_SECRET: z.string().min(32).optional(),
  TRUST_PROXY: z.string().default('false'),
  // 'invite' is accepted for old .env files and means 'closed'.
  REGISTRATION_MODE: z.enum(['open', 'invite', 'closed']).default('open'),
  EMAIL_VERIFICATION: z.enum(['true', 'false']).default('true'),
  CONTENT_CDN_ALLOWLIST: z.string().optional(),
  CONTENT_CONNECT_ALLOWLIST: z.string().optional(),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(50),
  MAX_HTML_MB: z.coerce.number().positive().default(10),
  MAX_ZIP_UNPACKED_MB: z.coerce.number().positive().default(200),
  MAX_ZIP_FILES: z.coerce.number().int().positive().default(1000),
  DEFAULT_QUOTA_MB: z.coerce.number().positive().default(1024),
  VERSION_KEEP: z.coerce.number().int().positive().default(20),
  SEED_SAMPLES: z.string().default('true'),
  SCHOOL_LIBRARY: z.enum(['true', 'false']).default('true'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z.enum(['true', 'false']).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  // Tests only: write emails to this file (JSON lines) instead of sending them. Ignored in production.
  MAIL_CAPTURE_FILE: z.string().optional(),
  LOG_LEVEL: z.string().default('info'),
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const e = schema.parse(env);
  const isProd = e.NODE_ENV === 'production';
  if (isProd && (!e.SESSION_SECRET || !e.CONTENT_SIGNING_SECRET)) {
    throw new Error('SESSION_SECRET and CONTENT_SIGNING_SECRET (32+ chars each) are required in production.');
  }
  const appOrigin = new URL(e.APP_URL).origin;
  const contentOrigin = new URL(e.CONTENT_URL).origin;
  if (appOrigin === contentOrigin) {
    throw new Error('APP_URL and CONTENT_URL must be different origins (that is the whole point of content isolation).');
  }
  const cdns = e.CONTENT_CDN_ALLOWLIST !== undefined ? csv(e.CONTENT_CDN_ALLOWLIST) : DEFAULT_CDNS;
  const trustProxy =
    e.TRUST_PROXY === 'true' ? true : e.TRUST_PROXY === 'false' ? false : /^\d+$/.test(e.TRUST_PROXY) ? Number(e.TRUST_PROXY) : e.TRUST_PROXY;
  const dataDir = path.resolve(e.DATA_DIR);
  return {
    env: e.NODE_ENV,
    isProd,
    appOrigin,
    contentOrigin,
    host: e.HOST,
    appPort: e.APP_PORT,
    contentPort: e.CONTENT_PORT,
    dataDir,
    webDist: e.WEB_DIST ? path.resolve(e.WEB_DIST) : undefined,
    // Dev/test fallbacks are random per process: sessions/content links just won't survive restarts.
    sessionSecret: e.SESSION_SECRET ?? randomSecret(),
    contentSecret: e.CONTENT_SIGNING_SECRET ?? randomSecret(),
    secureCookies: appOrigin.startsWith('https://'),
    trustProxy,
    registrationMode: e.REGISTRATION_MODE === 'open' ? ('open' as const) : ('closed' as const),
    emailVerification: e.EMAIL_VERIFICATION === 'true',
    cdnAllowlist: cdns,
    connectAllowlist: e.CONTENT_CONNECT_ALLOWLIST !== undefined ? csv(e.CONTENT_CONNECT_ALLOWLIST) : cdns,
    maxUploadBytes: e.MAX_UPLOAD_MB * 1024 * 1024,
    maxHtmlBytes: e.MAX_HTML_MB * 1024 * 1024,
    zipMaxUnpackedBytes: e.MAX_ZIP_UNPACKED_MB * 1024 * 1024,
    zipMaxEntries: e.MAX_ZIP_FILES,
    defaultQuotaBytes: e.DEFAULT_QUOTA_MB * 1024 * 1024,
    versionKeep: e.VERSION_KEEP,
    seedSamples: e.SEED_SAMPLES === 'true',
    schoolLibrary: e.SCHOOL_LIBRARY === 'true',
    mailCaptureFile: isProd ? undefined : e.MAIL_CAPTURE_FILE,
    smtp: e.SMTP_HOST
      ? {
          host: e.SMTP_HOST,
          port: e.SMTP_PORT,
          // Port 465 uses TLS from the start; 587/25 upgrade with STARTTLS.
          secure: e.SMTP_SECURE ? e.SMTP_SECURE === 'true' : e.SMTP_PORT === 465,
          user: e.SMTP_USER,
          pass: e.SMTP_PASS,
          from: e.SMTP_FROM ?? e.SMTP_USER ?? 'classdeck@localhost',
        }
      : null,
    logLevel: e.LOG_LEVEL,
  };
}

function randomSecret() {
  return crypto.getRandomValues(Buffer.alloc(32)).toString('base64url');
}
