import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

let n = 0;
async function signUp(page: Page) {
  await page.goto('/register');
  await page.getByLabel('Your name').fill('E2E Teacher');
  await page.getByLabel('Email').fill(`m2-${Date.now()}${n++}@school.test`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'My Library' })).toBeVisible();
}

test('zip lesson: upload, assets load in the sandbox, junk is reported, a cover is captured', async ({ page }) => {
  await signUp(page);
  await page.goto('/new?tab=upload');
  await page.locator('input[type=file]').setInputFiles(path.join(__dirname, 'fixtures/weather.zip'));
  await expect(page.getByRole('heading', { name: 'Weather Words' })).toBeVisible();
  await expect(page.getByText(/left out .*setup\.exe/)).toBeVisible();

  const frame = page.frameLocator('iframe[title="Weather Words"]');
  await expect(frame.locator('#js')).toHaveText('script loaded');
  await expect(frame.locator('h1')).toHaveCSS('color', 'rgb(3, 105, 161)');
  expect(await frame.locator('#dot').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);

  // A cover is captured automatically from the first screen and shown on the library card.
  await expect
    .poll(async () => (await (await page.request.get('/api/lessons')).json()).lessons.find((l: { title: string }) => l.title === 'Weather Words')?.coverUrl, { timeout: 15_000 })
    .toBeTruthy();
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Open Weather Words' }).locator('img')).toBeVisible();
});

test('editor autosaves a draft that can be restored after reload', async ({ page }) => {
  await signUp(page);
  await page.getByRole('link', { name: 'New lesson' }).click();
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('<title>Draft Lesson</title><h1>Work in progress</h1>');
  await expect(page.getByText(/Draft saved/)).toBeVisible({ timeout: 10_000 });

  await page.reload();
  await expect(page.getByText('You have unsaved changes')).toBeVisible();
  await page.getByRole('button', { name: 'Restore them' }).click();
  await expect(page.getByPlaceholder('Lesson title')).toHaveValue('Draft Lesson');
  await expect(page.frameLocator('iframe[title="Lesson preview"]').getByText('Work in progress')).toBeVisible();
  await page.getByRole('button', { name: 'Save lesson' }).click();
  await expect(page.getByRole('heading', { name: 'Draft Lesson' })).toBeVisible();

  // Saved → the draft is gone.
  await page.goto('/new');
  await page.waitForTimeout(800);
  await expect(page.getByText('You have unsaved changes')).toHaveCount(0);
});

test('version history: restore an older version', async ({ page }) => {
  await signUp(page);
  const created = await page.evaluate(async () => {
    const me = await (await fetch('/api/auth/me')).json();
    const h = { 'content-type': 'application/json', 'x-csrf-token': me.csrfToken };
    const { id } = await (await fetch('/api/lessons', { method: 'POST', headers: h, body: JSON.stringify({ title: 'Story', html: '<h1>First draft</h1>' }) })).json();
    await fetch(`/api/lessons/${id}`, { method: 'PUT', headers: h, body: JSON.stringify({ html: '<h1>Second draft</h1>' }) });
    return id as string;
  });
  await page.goto(`/lessons/${created}/history`);
  await page.getByRole('button', { name: /Version 1/ }).click();
  await expect(page.frameLocator('iframe[title="Version 1"]').getByText('First draft')).toBeVisible();
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await expect(page.getByText('Version 1 is now the current version')).toBeVisible();
  await expect(page.getByRole('button', { name: /Version 3/ })).toBeVisible();

  await page.goto(`/lessons/${created}`);
  await expect(page.frameLocator('iframe[title="Story"]').getByText('First draft')).toBeVisible();
});
