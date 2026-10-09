import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { E2E_ADMIN } from './global-setup';

// Emails go to a capture file in E2E (MAIL_CAPTURE_FILE); never in production.
const MAILBOX = 'test-results/e2e-data/mail.jsonl';
const lastCodeFor = (to: string) => {
  const mails = fs.readFileSync(MAILBOX, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { to: string; text: string });
  const m = mails.filter((x) => x.to === to).at(-1)!;
  return /\b(\d{6})\b/.exec(m.text)![1];
};

async function setVerification(page: Page, on: boolean) {
  await page.request.post('/api/auth/login', { data: { email: E2E_ADMIN.email, password: E2E_ADMIN.password }, headers: { origin: 'http://localhost:5173' } });
  const me = await (await page.request.get('/api/auth/me')).json();
  const r = await page.request.put('/api/admin/settings', { data: { emailVerification: on }, headers: { origin: 'http://localhost:5173', 'x-csrf-token': me.csrfToken } });
  expect(r.status()).toBe(200);
}

test('sign-up asks for the 6-digit code from the email, then creates the account', async ({ browser }) => {
  const adminCtx = await browser.newContext();
  await setVerification(await adminCtx.newPage(), true);
  try {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const email = `code-${Date.now()}@school.test`;
    await page.goto('/register');
    await expect(page.getByText('We’ll send a 6-digit code')).toBeVisible();
    await page.getByLabel('Your name').fill('Code Teacher');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('e2e-password-123');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await expect(page.getByText(`We sent a 6-digit code to ${email}.`)).toBeVisible();

    const code = lastCodeFor(email);
    await page.getByLabel('Verification code').fill(code === '000000' ? '111111' : '000000');
    await expect(page.getByText('That code isn’t right. 4 tries left.')).toBeVisible();
    // Pasting the whole line from the email works too.
    await page.getByLabel('Verification code').fill(`Your code: ${code}`);
    await expect(page.getByRole('heading', { name: 'My Library' })).toBeVisible();
    await ctx.close();
  } finally {
    await setVerification(await adminCtx.newPage(), false);
    await adminCtx.close();
  }
});
