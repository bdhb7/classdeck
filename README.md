# ClassDeck

Store and present HTML lessons. Teachers paste (or upload) the HTML that an AI tool made for them, keep it in a personal library, and present it full screen on the classroom TV.

Lessons can be a single HTML file (pasted or uploaded) or a `.zip` with an `index.html` plus its images, sounds, CSS and JavaScript. Every save is a version you can preview and restore; the editor autosaves drafts; covers are captured automatically from the lesson.

The library has folders (two levels), levels/classes (A1–C2, Pre-IELTS, IELTS, Kids, Young, iTalks), skills and free tags, full-text search (accent-insensitive, prefix matching), filters, favourites, duplicate, and a trash that keeps deleted lessons for 30 days. The level and skill lists live in `server/src/lessons/taxonomy.ts`.

**Sharing:** share a lesson with colleagues by email (*can view* / *can edit*; they get an in-app notification and an email), publish it to the **school library**, or create a **public link** that anyone can present without an account (optional expiry; turning it off or making a new link stops the old one at once). Recipients can "Save a copy" to change it freely. Lesson plans can have a public link too (teacher notes are never shown).

**Administration** (`/admin`, for administrators): choose who can sign up (anyone, or closed so only administrators add accounts), require new teachers to confirm their email with a 6-digit code, add accounts, lock/unlock, change roles and storage limits, send a "set a new password" link, turn the school library on/off, edit the level/class and skill lists, and read the activity log. Administrators never see passwords. Teachers manage their name, photo and password at `/profile`, and can reset a forgotten password by email.

**Lesson plans** put lessons in order for one class (drag to reorder, a private note per lesson) and present them back to back. While presenting a plan: arrow keys and Space go to the lesson; **PageDown/PageUp** (what most presentation clickers send) switch lessons when the lesson doesn't use them; **Shift+→/←** always switch. "Presenter notes" opens a separate window that follows the presentation and can control it — put it on the laptop screen with the TV as an extended display.

- **One container, one data folder.** Node 22 + Fastify + SQLite. Everything lives in `data/` (database + lesson files).
- **Lesson code is isolated.** Lessons run in a sandboxed iframe served from a *separate origin* (`CONTENT_URL`), so a lesson's JavaScript can never see a teacher's session or call the app's API. See [Security model](#security-model).

> Status: MVP complete (milestones 1–6) — see [PLAN.md](PLAN.md) for what's next.

## Quick start (development)

Requirements: Node.js 22+.

```bash
npm install
npm run dev
```

Open http://localhost:5173. The first account you create becomes the administrator (menu → Administration); every new account gets three sample lessons.

`npm run dev` starts:

| What | URL | Notes |
|---|---|---|
| Web UI (Vite, hot reload) | http://localhost:5173 | proxies `/api` to the app server |
| App server (API) | http://127.0.0.1:3000 | |
| Content server | http://127.0.0.1:3001 | serves lesson files; `localhost` vs `127.0.0.1` makes it a different *site*, so isolation is real even in dev |

Dev data goes to `server/data/` (change with `DATA_DIR`). Optional: copy `.env.example` to `.env` to override settings.

## Tests

```bash
npm test          # API tests (Vitest): auth, CSRF/origin checks, access control, content tokens, headers
npm run e2e       # Browser tests (Playwright): main flows, sandbox escape attempts, accessibility (axe) checks
```

First-time Playwright setup on a fresh Linux box: `npx playwright install --with-deps chromium`.

## Production (Docker)

```bash
cp .env.example .env
# Edit .env: set APP_URL, CONTENT_URL and generate both secrets:
openssl rand -base64 48   # → SESSION_SECRET
openssl rand -base64 48   # → CONTENT_SIGNING_SECRET
mkdir -p data && sudo chown 1000:1000 data   # the container runs as uid 1000
docker compose up -d --build
```

Then put a reverse proxy with HTTPS in front of ports 3000 (app) and 3001 (content) — or set `COMPOSE_PROFILES=caddy` in `.env` to run the bundled Caddy on ports 80/443 with automatic certificates (works with free `sslip.io` names for testing). **Step-by-step for Caddy, Nginx and Nginx Proxy Manager: [docs/DEPLOY.md](docs/DEPLOY.md).**

Update to a new version: `git pull && docker compose up -d --build` (database migrations run automatically on start).

## Configuration

All settings are environment variables (see [.env.example](.env.example)).

| Variable | Default | Meaning |
|---|---|---|
| `APP_URL` | `http://localhost:5173` | Public URL teachers use |
| `CONTENT_URL` | `http://127.0.0.1:3001` | Public URL for lesson files. Must be a different origin from `APP_URL` |
| `SESSION_SECRET`, `CONTENT_SIGNING_SECRET` | random per start (dev) | **Required in production**, 32+ chars each |
| `APP_PORT` / `CONTENT_PORT` | `3000` / `3001` | Listening ports |
| `DATA_DIR` | `./data` | Where the database and files are stored |
| `TRUST_PROXY` | `false` | `true` behind a reverse proxy (correct client IPs for rate limiting and logs) |
| `REGISTRATION_MODE` | `open` | Initial sign-up mode (`open` or `closed`); afterwards change it in Administration → Settings |
| `EMAIL_VERIFICATION` | `true` | Initial value: new sign-ups confirm their email with a 6-digit code (only when SMTP is set up); afterwards change it in Administration → Settings |
| `CONTENT_CDN_ALLOWLIST` | jsDelivr, cdnjs, unpkg, Google Fonts, Tailwind CDN, jQuery CDN | Hosts lessons may load CSS/JS/fonts/images from |
| `CONTENT_CONNECT_ALLOWLIST` | same as CDN list | Hosts lessons may `fetch()` from |
| `MAX_HTML_MB` / `MAX_UPLOAD_MB` | `10` / `50` | Max size of one HTML lesson / of an uploaded file (.zip) |
| `MAX_ZIP_UNPACKED_MB` / `MAX_ZIP_FILES` | `200` / `1000` | Max total unpacked size / number of files in a .zip |
| `DEFAULT_QUOTA_MB` | `1024` | Storage quota for new users |
| `VERSION_KEEP` | `20` | Versions kept per lesson |
| `SEED_SAMPLES` | `true` | Give new accounts the sample lessons |
| `SCHOOL_LIBRARY` | `true` | Initial value for the school library; afterwards change it in Administration → Settings |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` | — | Outgoing email. Empty `SMTP_HOST` = no email (everything else works) |

## Backup and restore

Everything is in `data/`. The scripts make a consistent snapshot even while the app is running:

```bash
scripts/backup.sh                  # → backups/classdeck-YYYYmmdd-HHMMSS.tar.gz (keeps the newest 14)
scripts/backup.sh /mnt/nas/classdeck 30
scripts/restore.sh backups/classdeck-20261007-020000.tar.gz
```

Nightly backup (root crontab, `crontab -e`):

```cron
0 2 * * * cd /opt/classdeck && scripts/backup.sh /mnt/backup/classdeck 30 >> /var/log/classdeck-backup.log 2>&1
```

Copy backups off the machine (NAS, another server, object storage). A backup that only lives on the same disk is not a backup.

## Security model

ClassDeck runs HTML/JavaScript written by its users and shows it to other people, so isolation is the core design rule:

1. **Separate origin for lesson content.** The app (`APP_URL`) and lesson files (`CONTENT_URL`) are served by two listeners. The content listener has no API routes and never reads cookies; the session cookie is host-only (`__Host-` prefix under HTTPS), so it is never sent to the content host.
2. **Sandboxed iframe** — `sandbox="allow-scripts allow-forms allow-popups allow-modals"` with **no** `allow-same-origin`, so lesson code runs in an opaque origin. The content server also sends `Content-Security-Policy: sandbox …`, so a lesson opened directly in a tab is sandboxed too.
3. **Signed, expiring content URLs** (HMAC, 6–12 h). Only users with access get one.
4. **CSP** on both origins. Lessons may load files only from the CDN allowlist and may only `fetch()` from the connect allowlist (prevents sending data to arbitrary servers).
5. **CSRF token + strict `Origin` check** on every state-changing request. (The content subdomain is "same-site" with the app, so SameSite cookies alone are not enough.)
6. **Access checks in one place** (`lessonPermission` / `requireLessonAccess`: owner → shared edit/view → school library view) — a lesson you can't see returns 404, never 403, so ids can't be probed.
7. **Public links** are 256-bit random tokens; every visit re-checks that the link is active and unexpired, the creator is not locked and the lesson is not in the trash. Tokens are masked in request logs.
8. **argon2id** password hashing, per-IP rate limit and per-account lockout on login, audit log of sign-ins and deletions.

**Uploads:** `.zip` files are read in memory and never extracted to disk or executed. Paths with `..`, absolute paths, symlinks and encrypted entries are rejected; sizes are checked against the real decompressed bytes (not the header) with a compression-ratio limit against zip bombs; only whitelisted file types (web pages, styles, scripts, images, audio, video, fonts) are kept, others are skipped and reported. Cover images must be PNG/JPEG/WebP (checked by content, not name). Each user has a storage quota.

Lessons get an in-memory `localStorage`/`sessionStorage` (the real ones are unavailable in a sandbox). Data a lesson saves there lasts until the page is reloaded.

## Project layout

```
server/           Fastify app + content server (TypeScript)
  src/auth/       sign-up, sign-in, sessions
  src/lessons/    lesson API, access checks, sample seeding
  src/content/    content server, signed URLs, bridge script injected into lessons
  src/storage/    content-addressed file store (data/blobs), zip reader, garbage collection
  src/db/         SQLite + migrations
  seed/           sample lessons
web/              React + Vite + Tailwind UI
e2e/              Playwright tests
scripts/          backup / restore
docs/DEPLOY.md    reverse proxy setup
```
