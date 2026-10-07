import yauzl, { type Entry, type ZipFile } from 'yauzl';
import { badRequest } from '../lib/errors.js';
import { ALLOWED_EXTENSIONS } from './blobs.js';

export interface ZipLimits {
  maxEntries: number;
  maxTotalBytes: number; // sum of uncompressed sizes
  maxFileBytes: number;
  maxRatio: number; // compression ratio above which an entry is treated as a zip bomb
}

export interface ZipResult {
  files: Map<string, Buffer>;
  entry: string;
  skipped: string[];
}

// macOS/Windows clutter that zips commonly carry; dropped silently.
const JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$|\._)/i;
const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

/**
 * Turns an archive path into a safe relative path, or returns null if it must be rejected.
 * Rejects absolute paths, drive letters, "..", control characters and empty segments.
 */
export function safeZipPath(raw: string): string | null {
  const p = raw.replace(/\\/g, '/').normalize('NFC');
  if (p.startsWith('/') || /^[a-zA-Z]:/.test(p)) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(p)) return null;
  const parts = p.split('/');
  if (parts[parts.length - 1] === '') parts.pop(); // directory entry
  if (!parts.length || parts.some((s) => s === '' || s === '.' || s === '..')) return null;
  if (parts.join('/').length > 300) return null;
  return parts.join('/');
}

const open = (buf: Buffer) =>
  new Promise<ZipFile>((resolve, reject) =>
    yauzl.fromBuffer(buf, { lazyEntries: true, validateEntrySizes: true, strictFileNames: false, decodeStrings: true }, (err, zip) =>
      err || !zip ? reject(err ?? new Error('zip')) : resolve(zip),
    ),
  );

function readEntry(zip: ZipFile, entry: Entry, maxBytes: number) {
  return new Promise<Buffer>((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) return reject(err ?? new Error('stream'));
      const chunks: Buffer[] = [];
      let total = 0;
      stream.on('data', (c: Buffer) => {
        total += c.length;
        // Never trust the header: stop as soon as the real output exceeds the limit.
        if (total > maxBytes) {
          stream.destroy(new Error('entry too large'));
          return;
        }
        chunks.push(c);
      });
      stream.on('error', reject);
      stream.on('end', () => resolve(Buffer.concat(chunks)));
    });
  });
}

/** Reads a lesson .zip fully in memory with strict limits. Nothing is ever written to disk or executed. */
export async function readLessonZip(buf: Buffer, limits: ZipLimits): Promise<ZipResult> {
  let zip: ZipFile;
  try {
    zip = await open(buf);
  } catch {
    throw badRequest('This ZIP file is damaged or not a ZIP file.', 'bad_zip');
  }
  if (zip.entryCount > limits.maxEntries) {
    closeQuietly(zip);
    throw badRequest(`This ZIP has too many files (limit ${limits.maxEntries}).`, 'zip_too_many');
  }

  const files = new Map<string, Buffer>();
  const skipped: string[] = [];
  let declaredTotal = 0;
  let actualTotal = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', async (entry: Entry) => {
        try {
          const name = entry.fileName;
          const isDir = name.endsWith('/') || name.endsWith('\\');
          const safe = safeZipPath(name);
          if (!safe) throw badRequest(`This ZIP contains an unsafe path: “${name.slice(0, 80)}”.`, 'zip_unsafe_path');
          if (isDir || JUNK.test(safe)) return zip.readEntry();

          const mode = (entry.externalFileAttributes >>> 16) & S_IFMT;
          if (mode === S_IFLNK) throw badRequest(`This ZIP contains a symbolic link (“${safe}”), which is not allowed.`, 'zip_symlink');
          if (entry.isEncrypted()) throw badRequest('Password-protected ZIP files are not supported.', 'zip_encrypted');

          const ext = safe.split('.').pop()?.toLowerCase() ?? '';
          if (!safe.includes('.') || !ALLOWED_EXTENSIONS.has(ext)) {
            skipped.push(safe);
            return zip.readEntry();
          }

          declaredTotal += entry.uncompressedSize;
          if (entry.uncompressedSize > limits.maxFileBytes) throw badRequest(`“${safe}” is too large.`, 'zip_file_too_large');
          if (declaredTotal > limits.maxTotalBytes) throw badRequest('The files in this ZIP are too large in total.', 'zip_too_large');
          if (entry.compressedSize > 0 && entry.uncompressedSize > 1024 * 1024 && entry.uncompressedSize / entry.compressedSize > limits.maxRatio) {
            throw badRequest('This ZIP looks malformed (suspicious compression).', 'zip_bomb');
          }

          const data = await readEntry(zip, entry, Math.min(limits.maxFileBytes, limits.maxTotalBytes - actualTotal));
          actualTotal += data.length;
          if (files.has(safe)) throw badRequest(`This ZIP contains “${safe}” twice.`, 'zip_duplicate');
          files.set(safe, data);
          zip.readEntry();
        } catch (e) {
          reject(e);
        }
      });
      zip.readEntry();
    });
  } catch (e) {
    closeQuietly(zip);
    if (e instanceof Error && 'statusCode' in e) throw e;
    throw badRequest('This ZIP file could not be read (it may be damaged or too large).', 'bad_zip');
  }

  stripCommonFolder(files);
  const entry = findEntry([...files.keys()]);
  if (!entry) throw badRequest('The ZIP must contain an index.html file.', 'zip_no_index');
  return { files, entry, skipped };
}

function closeQuietly(zip: ZipFile) {
  try {
    zip.close();
  } catch {
    /* already closed */
  }
}

/** "my-lesson/index.html, my-lesson/img/a.png" → "index.html, img/a.png" when everything sits in one folder. */
function stripCommonFolder(files: Map<string, Buffer>) {
  const keys = [...files.keys()];
  if (!keys.length || keys.some((k) => !k.includes('/'))) return;
  const top = keys[0].split('/')[0];
  if (!keys.every((k) => k.startsWith(`${top}/`))) return;
  const moved = keys.map((k) => [k.slice(top.length + 1), files.get(k)!] as const);
  files.clear();
  for (const [k, v] of moved) files.set(k, v);
  stripCommonFolder(files);
}

function findEntry(paths: string[]) {
  const lower = new Map(paths.map((p) => [p.toLowerCase(), p]));
  for (const name of ['index.html', 'index.htm']) if (lower.has(name)) return lower.get(name)!;
  const rootHtml = paths.filter((p) => !p.includes('/') && /\.html?$/i.test(p));
  return rootHtml.length === 1 ? rootHtml[0] : null;
}
