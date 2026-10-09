import { expect, test, type Page } from '@playwright/test';

let n = 0;
async function signUp(page: Page) {
  await page.goto('/register');
  await page.getByLabel('Your name').fill('E2E Teacher');
  await page.getByLabel('Email').fill(`m3-${Date.now()}${n++}@school.test`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'My Library' })).toBeVisible();
}

const cardTitles = (page: Page) => page.locator('main ul li a.line-clamp-2');

test('organise: folder, details, filters, search, favourites', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New folder' }).click();
  await page.getByLabel('Folder name').fill('IELTS Writing');
  await page.getByRole('button', { name: 'Create' }).click();

  await page.getByRole('button', { name: 'More actions for Sample: Past Simple Quiz' }).click();
  await page.getByRole('menuitem', { name: 'Edit details' }).click();
  await page.getByRole('button', { name: 'IELTS', exact: true }).click();
  await page.getByRole('button', { name: 'Writing', exact: true }).click();
  await page.getByLabel('Tags').fill('task 2');
  await page.keyboard.press('Enter');
  await page.getByLabel('Folder', { exact: true }).selectOption({ label: 'IELTS Writing' });
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByRole('link', { name: /IELTS Writing/ }).click();
  await expect(page.getByRole('heading', { name: 'IELTS Writing' })).toBeVisible();
  await expect(cardTitles(page)).toHaveText(['Sample: Past Simple Quiz']);

  await page.getByRole('link', { name: 'All lessons' }).click();
  await page.getByLabel('Filter by level').selectOption('IELTS');
  await expect(page).toHaveURL(/\?level=IELTS$/);
  await expect(cardTitles(page)).toHaveText(['Sample: Past Simple Quiz']);
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(cardTitles(page)).toHaveCount(3);

  await page.getByPlaceholder('Search title, description, tags…').fill('adjectiv');
  await expect(cardTitles(page)).toHaveText(['Sample: Word Matching Game']);
  await page.getByRole('button', { name: 'Clear' }).click();

  await page.getByRole('button', { name: 'Add Sample: Animal Flashcards to favorites' }).click();
  await page.getByRole('link', { name: 'Favorites' }).click();
  await expect(cardTitles(page)).toHaveText(['Sample: Animal Flashcards']);
});

test('duplicate, trash with undo, restore from trash, delete forever', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'More actions for Sample: Word Matching Game' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(cardTitles(page)).toHaveCount(4);

  await page.getByRole('button', { name: 'More actions for Copy of Sample: Word Matching Game' }).click();
  await page.getByRole('menuitem', { name: 'Move to trash' }).click();
  await expect(cardTitles(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(cardTitles(page)).toHaveCount(4);

  await page.getByRole('button', { name: 'More actions for Copy of Sample: Word Matching Game' }).click();
  await page.getByRole('menuitem', { name: 'Move to trash' }).click();
  await page.getByRole('link', { name: 'Trash' }).click();
  await expect(page.getByRole('listitem').getByText('Copy of Sample: Word Matching Game')).toBeVisible();
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();

  await page.goto('/');
  await page.getByRole('button', { name: 'More actions for Copy of Sample: Word Matching Game' }).click();
  await page.getByRole('menuitem', { name: 'Move to trash' }).click();
  await page.goto('/trash');
  await page.getByRole('button', { name: 'Delete Copy of Sample: Word Matching Game forever' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete forever' }).click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();
});
