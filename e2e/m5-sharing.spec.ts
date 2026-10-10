import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

// Extra browser contexts (second teacher, guest…) are closed after each test so memory doesn't pile up.
const opened: BrowserContext[] = [];
async function newContextPage(browser: Browser) {
  const ctx = await browser.newContext();
  opened.push(ctx);
  return ctx.newPage();
}
test.afterEach(async () => {
  for (const c of opened.splice(0)) await c.close();
});


let n = 0;
async function teacher(browser: Browser, name: string) {
  const page = await newContextPage(browser);
  const email = `m5-${Date.now()}-${n++}@school.test`;
  await page.goto('/register');
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'My Library' })).toBeVisible();
  return { page, email };
}

async function openShare(page: Page, title: string) {
  await page.goto('/');
  await page.getByRole('button', { name: `More actions for ${title}` }).click();
  await page.getByRole('menuitem', { name: 'Share…' }).click();
}

test('share with a colleague, who gets notified, sees it, and saves a copy', async ({ browser }) => {
  const lan = await teacher(browser, 'Ms Lan');
  const nam = await teacher(browser, 'Mr Nam');

  await openShare(lan.page, 'Sample: Past Simple Quiz');
  await lan.page.getByPlaceholder('colleague@school.edu').fill(nam.email);
  await lan.page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(lan.page.getByText(nam.email, { exact: true })).toBeVisible();

  // Once shared, the card gets its own Share button and the menu drops the item.
  await lan.page.keyboard.press('Escape');
  await expect(lan.page.getByRole('button', { name: 'Shared: 1 person. Manage sharing of Sample: Past Simple Quiz' })).toBeVisible();
  await lan.page.getByRole('button', { name: 'More actions for Sample: Past Simple Quiz' }).click();
  await expect(lan.page.getByRole('menuitem', { name: 'Edit details' })).toBeVisible();
  await expect(lan.page.getByRole('menuitem', { name: 'Share…' })).toHaveCount(0);
  await lan.page.keyboard.press('Escape');

  await nam.page.reload();
  await expect(nam.page.getByRole('button', { name: 'Notifications, 1 new' })).toBeVisible();
  await nam.page.getByRole('link', { name: 'Shared with me' }).click();
  await expect(nam.page.locator('main ul li a.line-clamp-2')).toHaveText(['Sample: Past Simple Quiz']);
  await expect(nam.page.getByText('by Ms Lan')).toBeVisible();
  // View-only: no code editing.
  await expect(nam.page.getByRole('link', { name: 'Edit code of Sample: Past Simple Quiz' })).toHaveCount(0);

  await nam.page.getByRole('link', { name: 'Open Sample: Past Simple Quiz' }).click();
  await expect(nam.page.getByText('Shared by Ms Lan · you can view')).toBeVisible();
  await nam.page.getByRole('button', { name: 'Save a copy to my library' }).click();
  await expect(nam.page.getByRole('button', { name: 'Share' })).toBeVisible(); // now the owner of the copy
});

test('public link: a guest presents without an account; turning it off stops it', async ({ browser }) => {
  const lan = await teacher(browser, 'Ms Lan');
  await openShare(lan.page, 'Sample: Word Matching Game');
  await lan.page.getByRole('button', { name: 'Create public link' }).click();
  const url = await lan.page.getByLabel('Public link').inputValue();
  expect(url).toMatch(/\/s\/[A-Za-z0-9_-]{43}$/);

  const guest = await newContextPage(browser);
  await guest.goto(url);
  await expect(guest.getByRole('heading', { name: 'Sample: Word Matching Game' })).toBeVisible();
  await guest.getByRole('button', { name: 'Start' }).click();
  await expect(guest.frameLocator('iframe[title="Sample: Word Matching Game"]').getByText('Match the Word to its Meaning')).toBeVisible();
  // A guest has no session: the API stays closed.
  expect((await guest.request.get('/api/lessons')).status()).toBe(401);

  await lan.page.getByRole('button', { name: 'Turn off link' }).click();
  await expect(lan.page.getByRole('button', { name: 'Create public link' })).toBeVisible();
  await guest.goto(url);
  await expect(guest.getByText('This link has expired or was turned off')).toBeVisible();
});
