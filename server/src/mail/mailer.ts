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
export function simpleEmail(opts: { to: string; subject: string; lines: string[]; buttonText: string; buttonUrl: string }): Mail {
  const text = [...opts.lines, '', `${opts.buttonText}: ${opts.buttonUrl}`, '', '— ClassDeck'].join('\n');
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7fb;font-family:Segoe UI,Arial,sans-serif;color:#161a2b">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:28px;border:1px solid #e3e6ef">
<p style="margin:0 0 20px;font-weight:700;font-size:18px;color:#4f46e5">ClassDeck</p>
${opts.lines.map((l) => `<p style="margin:0 0 12px;font-size:16px;line-height:1.5">${esc(l)}</p>`).join('\n')}
<p style="margin:24px 0 0"><a href="${esc(opts.buttonUrl)}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:10px">${esc(opts.buttonText)}</a></p>
</div></body></html>`;
  return { to: opts.to, subject: opts.subject, text, html };
}
