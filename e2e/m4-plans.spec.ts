import { expect, test, type Page } from '@playwright/test';

let n = 0;
async function signUp(page: Page) {
  await page.goto('/register');
  await page.getByLabel('Your name').fill('E2E Teacher');
  await page.getByLabel('Email').fill(`m4-${Date.now()}${n++}@school.test`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'My Library' })).toBeVisible();
}

test('build a lesson plan, present it with clicker keys, and follow it in the notes window', async ({ page, context }) => {
  await signUp(page);

  await page.getByRole('link', { name: 'Lesson plans' }).click();
  await page.getByRole('button', { name: 'New lesson plan' }).click();
  await page.getByLabel('Name').fill('Friday 7B');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByLabel('Lesson plan name')).toHaveValue('Friday 7B');

  await page.getByRole('button', { name: 'Add lessons' }).click();
  await page.getByRole('checkbox', { name: /Animal Flashcards/ }).click();
  await page.getByRole('checkbox', { name: /Past Simple Quiz/ }).click();
  await page.getByRole('button', { name: 'Add 2 lessons' }).click();
  const titles = page.locator('ol > li a.font-semibold');
  await expect(titles).toHaveText(['Sample: Animal Flashcards', 'Sample: Past Simple Quiz']);

  await page.getByLabel('Teacher notes for Sample: Past Simple Quiz').fill('Mini whiteboards!');
  await expect(page.getByText('Saved')).toBeVisible();

  // Keyboard-accessible reordering.
  await page.getByRole('button', { name: 'Move Sample: Past Simple Quiz up' }).click();
  await expect(titles).toHaveText(['Sample: Past Simple Quiz', 'Sample: Animal Flashcards']);
  await page.reload();
  await expect(titles).toHaveText(['Sample: Past Simple Quiz', 'Sample: Animal Flashcards']);

  const [notes] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: 'Presenter notes' }).click()]);
  await expect(notes.getByText('Presentation not open')).toBeVisible();

  await page.bringToFront();
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await expect(page).toHaveURL(/\/present\/plan\//);
  await expect(notes.getByText('Following the presentation')).toBeVisible();
  await expect(notes.getByRole('heading', { level: 2 })).toHaveText('Sample: Past Simple Quiz');
  await expect(notes.getByText('Mini whiteboards!')).toBeVisible();

  // The quiz doesn't use PageDown, so a clicker moves to the next lesson.
  await page.waitForTimeout(500);
  await page.keyboard.press('PageDown');
  await expect(notes.getByRole('heading', { level: 2 })).toHaveText('Sample: Animal Flashcards');
  // Flashcards use the arrow keys themselves: → stays, Shift+← goes back.
  await page.waitForTimeout(500);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  await expect(notes.getByRole('heading', { level: 2 })).toHaveText('Sample: Animal Flashcards');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(notes.getByRole('heading', { level: 2 })).toHaveText('Sample: Past Simple Quiz');

  // The notes window controls the presentation too.
  await notes.getByRole('button', { name: 'Next lesson' }).click();
  await expect(page.frameLocator('iframe[title="Sample: Animal Flashcards"]').getByText('Animal Flashcards')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/plans\/[0-9A-Z]{26}$/);
});
