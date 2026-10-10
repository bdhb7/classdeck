import fs from 'node:fs';
import nodemailer from 'nodemailer';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../config.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  readonly enabled: boolean;
  /** Fire-and-forget: never throws, never delays the request that triggered it. */
  send(mail: Mail): void;
}

export function createMailer(cfg: Config, log: FastifyBaseLogger | Console): Mailer {
  if (cfg.mailCaptureFile) {
    const file = cfg.mailCaptureFile;
    return { enabled: true, send: (m) => fs.appendFileSync(file, JSON.stringify({ ...m, at: Date.now() }) + '\n') };
  }
  if (!cfg.smtp) {
    return { enabled: false, send: (m) => log.info(`Email not sent (SMTP not configured): "${m.subject}" to ${m.to}`) };
  }
  const transport = nodemailer.createTransport({
    host: cfg.smtp.host,
    port: cfg.smtp.port,
    secure: cfg.smtp.secure,
    auth: cfg.smtp.user ? { user: cfg.smtp.user, pass: cfg.smtp.pass } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
  });
  return {
    enabled: true,
    send(mail) {
      transport
        .sendMail({ from: cfg.smtp!.from, ...mail })
        .then(() => log.info(`Email sent: "${mail.subject}" to ${mail.to}`))
        .catch((err: Error) => log.error(`Email failed: "${mail.subject}" to ${mail.to}: ${err.message}`));
    },
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A plain, readable email with one call-to-action button. All values are escaped. */
export function simpleEmail(opts: {
  to: string;
  subject: string;
  lines: string[];
  buttonText?: string;
  buttonUrl?: string;
  code?: string;
  /** Small print after the code/button. */
  footer?: string;
}): Mail {
  const text = [
    ...opts.lines,
    ...(opts.code ? ['', `    ${opts.code}`] : []),
    ...(opts.buttonUrl ? ['', `${opts.buttonText}: ${opts.buttonUrl}`] : []),
    ...(opts.footer ? ['', opts.footer] : []),
    '',
    '— ClassDeck',
  ].join('\n');
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#fdf3f7;font-family:Segoe UI,Arial,sans-serif;color:#2a1a24">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:28px;border:1px solid #f3d4e1">
<p style="margin:0 0 20px;font-weight:700;font-size:18px;color:#be185d">ClassDeck</p>
${opts.lines.map((l) => `<p style="margin:0 0 12px;font-size:16px;line-height:1.5">${esc(l)}</p>`).join('\n')}
${opts.code ? `<p style="margin:20px 0;font-size:34px;font-weight:700;letter-spacing:10px;color:#be185d;font-family:Consolas,Menlo,monospace">${esc(opts.code)}</p>` : ''}
${opts.footer ? `<p style="margin:16px 0 0;font-size:13px;color:#6c5161">${esc(opts.footer)}</p>` : ''}
${opts.buttonUrl ? `<p style="margin:24px 0 0"><a href="${esc(opts.buttonUrl)}" style="display:inline-block;background:#be185d;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:10px">${esc(opts.buttonText ?? opts.buttonUrl)}</a></p>` : ''}
</div></body></html>`;
  return { to: opts.to, subject: opts.subject, text, html };
}
