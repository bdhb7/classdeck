import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DB } from '../db/index.js';

export interface ManifestFile {
  h: string; // sha256 hex
  s: number; // size in bytes
  t: string; // mime type
}

export interface Manifest {
  entry: string;
  files: Record<string, ManifestFile>;
}

const HASH_RE = /^[a-f0-9]{64}$/;

export class BlobStore {
  constructor(
    private db: DB,
    private dir: string,
  ) {
    fs.mkdirSync(dir, { recursive: true });
  }

  pathFor(hash: string) {
    if (!HASH_RE.test(hash)) throw new Error('invalid blob hash');
    return path.join(this.dir, hash.slice(0, 2), hash);
  }

  /** Stores bytes once (dedup by sha256) and returns the hash. */
  put(data: Buffer): string {
    const hash = crypto.createHash('sha256').update(data).digest('hex');
    const file = this.pathFor(hash);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, data);
      fs.renameSync(tmp, file);
    }
    this.db
      // Re-storing existing bytes refreshes created_at, so the garbage collector's grace period protects them too.
      .prepare('INSERT INTO blobs (hash, size, created_at) VALUES (?, ?, ?) ON CONFLICT(hash) DO UPDATE SET created_at = excluded.created_at')
      .run(hash, data.length, Date.now());
    return hash;
  }

  read(hash: string): Buffer {
    return fs.readFileSync(this.pathFor(hash));
  }

  stream(hash: string) {
    return fs.createReadStream(this.pathFor(hash));
  }
}

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  vtt: 'text/vtt; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  webm: 'video/webm',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
};

export const ALLOWED_EXTENSIONS = new Set(Object.keys(MIME));

export function mimeFor(p: string): string | undefined {
  const ext = p.split('.').pop()?.toLowerCase() ?? '';
  return MIME[ext];
}
