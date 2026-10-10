# Deploying ClassDeck

ClassDeck needs **two public HTTPS hostnames** pointing at the same server:

| Hostname (example) | Proxies to | Purpose |
|---|---|---|
| `classdeck.school.edu` | `127.0.0.1:3000` | the app (`APP_URL`) |
| `content.classdeck.school.edu` | `127.0.0.1:3001` | lesson files (`CONTENT_URL`) |

The second hostname is what keeps lesson JavaScript away from teachers' sessions. Do not point both at the same port, and do not serve them under one hostname with different paths — that would put them in the same origin.

> **Even stronger:** use a hostname on a *different registered domain* for content, e.g. `classdeck-content.net`. Then the browser treats it as a different *site*, not just a different origin. Just set `CONTENT_URL` accordingly; nothing else changes.

## 1. DNS and server

1. Create two DNS `A`/`AAAA` records (or one record + a `CNAME`) for both hostnames → your server's IP.
2. On the server (any Linux with Docker and the compose plugin):

   ```bash
   sudo mkdir -p /opt/classdeck && sudo chown $USER /opt/classdeck
   git clone <this repo> /opt/classdeck && cd /opt/classdeck
   cp .env.example .env
   ```

3. Edit `.env`:

   ```ini
   APP_URL=https://classdeck.school.edu
   CONTENT_URL=https://content.classdeck.school.edu
   SESSION_SECRET=<openssl rand -base64 48>
   CONTENT_SIGNING_SECRET=<openssl rand -base64 48>
   TRUST_PROXY=true
   REGISTRATION_MODE=open      # switch to "closed" in Administration → Settings once your teachers have joined
   ```

4. Start it:

   ```bash
   mkdir -p data && sudo chown 1000:1000 data
   docker compose up -d --build
   docker compose logs -f         # should say "ClassDeck app → https://…"
   curl -s 127.0.0.1:3000/api/healthz   # {"ok":true}
   ```

5. Open the firewall only for 80/443 (ports 3000/3001 are bound to localhost by `docker-compose.yml`).

6. Visit `APP_URL` and **create the administrator account immediately** — the first account to sign up becomes admin.

## 2-quick. Bundled Caddy (one command, ports 80/443)

`docker-compose.yml` includes an optional Caddy service. It listens on 80/443, gets Let's Encrypt certificates for `APP_URL` and `CONTENT_URL`, and forwards to the app container over the internal Docker network. Use it when nothing else on the host uses ports 80/443.

No domain yet? [sslip.io](https://sslip.io) names resolve to the IP written inside them, so they work for testing straight away. For a server with public IP `203.0.113.10`:

```ini
# .env
APP_URL=https://classdeck.203-0-113-10.sslip.io
CONTENT_URL=https://content.203-0-113-10.sslip.io
COMPOSE_PROFILES=caddy
TRUST_PROXY=true
# BIND_ADDR stays unset (127.0.0.1): only Caddy talks to the app
```

```bash
docker compose up -d --build
docker compose logs -f caddy      # look for "certificate obtained successfully" for both names
```

Firewall: allow TCP 80 and 443 (and UDP 443 for HTTP/3) from the Internet — Let's Encrypt must reach port 80/443 to issue certificates. Later, switch to a real domain by changing the two URLs; Caddy fetches new certificates on restart.

## 2a. Caddy (simplest — automatic HTTPS)

`/etc/caddy/Caddyfile`:

```caddy
classdeck.school.edu {
    encode zstd gzip
    request_body {
        max_size 60MB
    }
    reverse_proxy 127.0.0.1:3000
}

content.classdeck.school.edu {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3001
}
```

`sudo systemctl reload caddy`. Caddy fetches and renews certificates for both names.

## 2b. Nginx

```nginx
# /etc/nginx/sites-available/classdeck
server {
    listen 443 ssl;
    http2 on;
    server_name classdeck.school.edu;
    ssl_certificate     /etc/letsencrypt/live/classdeck.school.edu/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/classdeck.school.edu/privkey.pem;

    client_max_body_size 60m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}

server {
    listen 443 ssl;
    http2 on;
    server_name content.classdeck.school.edu;
    ssl_certificate     /etc/letsencrypt/live/content.classdeck.school.edu/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/content.classdeck.school.edu/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # Do NOT add cookies, auth or add_header X-Frame-Options here: the app must be able to frame this host.
    }
}

server {
    listen 80;
    server_name classdeck.school.edu content.classdeck.school.edu;
    return 301 https://$host$request_uri;
}
```

Certificates: `sudo certbot --nginx -d classdeck.school.edu -d content.classdeck.school.edu` (or a wildcard `*.classdeck.school.edu`).

ClassDeck sets its own security headers (CSP, HSTS, X-Frame-Options…). Don't add global `add_header X-Frame-Options DENY` or a CSP in Nginx for these hosts — it would break lesson display.

## 2c. Nginx Proxy Manager

Create two **Proxy Hosts**:

| Domain | Scheme | Forward host | Port | Options |
|---|---|---|---|---|
| `classdeck.school.edu` | http | *see below* | 3000 | Block common exploits ✔, Websockets ✔ |
| `content.classdeck.school.edu` | http | *see below* | 3001 | Block common exploits ✔ |

On the **SSL** tab of each: request a Let's Encrypt certificate, enable *Force SSL* and *HTTP/2*. On the app host's **Advanced** tab add `client_max_body_size 60m;`.

*Forward host:* NPM usually runs in its own container, where `127.0.0.1` means NPM itself. Either:

- put both on one Docker network (recommended): in ClassDeck's `docker-compose.yml` remove the `ports:` section and add

  ```yaml
      networks: [npm]
  networks:
    npm:
      external: true
      name: <the network NPM is on, e.g. npm_default>
  ```

  then use forward host `classdeck`; or
- keep `ports:` but bind to the Docker bridge IP (e.g. `"172.17.0.1:3000:3000"`) and use that IP as the forward host.

## 3. First steps as administrator

1. Sign up first — that account is the administrator. Open the account menu (your initials, top right) → **Administration**.
2. **Settings → Who can create an account?** Leave "Anyone with the address" while your teachers join (with SMTP set up, they confirm their email with a 6-digit code), then switch to **Closed**.
3. **People → Add a teacher** for anyone who should join while sign-up is closed: they get an email with a link to choose their password (without SMTP, copy the link and send it yourself via Zalo/Teams/email).
4. **Settings → Levels / classes and skills**: adapt the labels to your school. Renaming a label relabels every lesson that has it.
5. **People**: adjust storage limits if needed (default 1 GB each).

If an administrator forgets their password and email isn't set up, another administrator can create a password link for them (People → ⋯ → Password link).

## 4. Checks after deploying

- `https://classdeck.school.edu` loads; sign up the admin account.
- Open a sample lesson → **Present**: it goes full screen and arrow keys work.
- `curl -sI https://content.classdeck.school.edu/healthz` → `200`, and has **no** `set-cookie`.
- In the browser dev tools on a lesson page, the lesson iframe's URL starts with your `CONTENT_URL`.

## Email (SMTP)

Add to `.env`, then `docker compose up -d`:

```ini
SMTP_HOST=mail.example.com
SMTP_PORT=465
SMTP_USER=notifications@example.com
SMTP_PASS=********
SMTP_FROM="ClassDeck <notifications@example.com>"
```

Check it by sending a test email (waits and prints the server's answer):

```bash
docker compose exec classdeck node dist/cli/test-email.js you@example.com
```

In normal use sending happens in the background; failures are logged (`docker compose logs classdeck | grep -i email`) and never block the app. If you see `535 authentication failed`, check the username/password with your mail provider (some require an app password or enabling SMTP for the mailbox).

## Running on Windows Server

Use Docker Desktop (WSL 2 backend) or a small Linux VM on Hyper-V — the container is identical. For the proxy, IIS with *Application Request Routing* + *URL Rewrite* works: create two sites (one per hostname) each with a reverse-proxy rule to `http://127.0.0.1:3000` and `http://127.0.0.1:3001`; enable "Preserve host header" (`system.webServer/proxy preserveHostHeader=true`) and raise *maxAllowedContentLength* to 60 MB on the app site.

## Quick test by IP (no domain, no proxy)

For short tests only. Traffic is plain HTTP, so the screen wake lock and the clipboard button don't work, and
because app and content share one host name (only the port differs) the browser sends the session cookie to the
content port too. The content server ignores it and lesson code can't read it, but use real host names (above)
for anything beyond testing.

If the firewall only allows 80 and 443, put the app on 80 and the content on 443 — **as plain HTTP**:

```ini
# .env
APP_URL=http://203.0.113.10              # the public IP you type in the browser
CONTENT_URL=http://203.0.113.10:443      # http on port 443, no TLS
BIND_ADDR=0.0.0.0                         # not the public IP: cloud VMs don't have it on an interface
APP_HOST_PORT=80
CONTENT_HOST_PORT=443
TRUST_PROXY=false
```

Or keep the default ports (`APP_URL=http://203.0.113.10:3000`, `CONTENT_URL=http://203.0.113.10:3001`, no
`*_HOST_PORT`) and allow TCP 3000–3001 in the firewall, ideally only from your own IP. On Google Cloud:

```bash
gcloud compute firewall-rules create classdeck-test --allow tcp:3000-3001 \
  --source-ranges <your-ip>/32 --target-tags classdeck-test
gcloud compute instances add-tags <vm-name> --tags classdeck-test --zone <zone>
```

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Lesson area is blank, browser console says *refused to frame* | `CONTENT_URL` in `.env` doesn't match the real content hostname, or the proxy adds `X-Frame-Options`/CSP to the content host |
| "Request blocked (bad origin)" on sign-in | `APP_URL` doesn't exactly match the address in the browser (scheme, host, port) |
| Everyone shares one rate limit / audit log shows the proxy IP | set `TRUST_PROXY=true` |
| "This lesson link has expired" | the presenter page was open for over 6 hours; reload it |
| Container exits with "SESSION_SECRET … required" | secrets missing from `.env` |
| Permission denied on `/data` | `sudo chown -R 1000:1000 data` |
| Caddy log: `challenge failed` / no certificate | Ports 80/443 not reachable from the Internet (cloud firewall), another service already uses them, or the DNS name doesn't point to this server |
| `failed to bind host port <public-ip>:3000 … cannot assign requested address` | The public IP was put in `ports`. Use `BIND_ADDR=0.0.0.0` (or keep 127.0.0.1 behind a proxy) |
| `bind: address already in use` on port 80/443 | Another web server (nginx, apache, caddy) runs on the host: `sudo ss -ltnp \| grep -E ':(80\|443) '` |
| Works on the server (`curl 127.0.0.1:3000`) but not from outside | Cloud firewall / `ufw` doesn't allow 3000–3001, or `BIND_ADDR` is still 127.0.0.1 |
