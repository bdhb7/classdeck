// Sends one test email with the SMTP settings from the environment, and waits for the result.
// Usage: node dist/cli/test-email.js you@example.com
import nodemailer from 'nodemailer';
import { loadConfig } from '../config.js';
import { simpleEmail } from '../mail/mailer.js';

const to = process.argv[2];
if (!to) {
  console.error('Usage: node dist/cli/test-email.js <recipient>');
  process.exit(2);
}
const cfg = loadConfig();
if (!cfg.smtp) {
  console.error('SMTP_HOST is not set: email is disabled.');
  process.exit(1);
}
const s = cfg.smtp;
console.log(`Sending via ${s.host}:${s.port} (${s.secure ? 'TLS' : 'STARTTLS'}) as ${s.user ?? '(no login)'} from ${s.from} to ${to} …`);
const transport = nodemailer.createTransport({
  host: s.host,
  port: s.port,
  secure: s.secure,
  auth: s.user ? { user: s.user, pass: s.pass } : undefined,
  connectionTimeout: 15_000,
});
try {
  const mail = simpleEmail({
    to,
    subject: 'ClassDeck test email',
    lines: ['This is a test email from ClassDeck.', 'If you can read this, email notifications are working.'],
    buttonText: 'Open ClassDeck',
    buttonUrl: cfg.appOrigin,
  });
  const info = await transport.sendMail({ from: s.from, ...mail });
  console.log(`Sent. Server response: ${info.response}`);
} catch (err) {
  console.error(`Failed: ${(err as Error).message}`);
  process.exit(1);
}
