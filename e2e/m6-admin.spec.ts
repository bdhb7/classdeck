import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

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
const mail = () => `m6-${Date.now()}-${n++}@school.test`;

async function signUp(page: Page, name: string, email = mail()) {
  await page.goto('/register');
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'My Library' })).toBeVisible();
  return email;
}

import { E2E_ADMIN as ADMIN } from './global-setup';

async function asAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password').fill(ADMIN.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'My Library' })).toBeVisible();
}

// Whatever happens in a test, leave sign-up open for the other spec files.
test.afterAll(async ({ browser }) => {
  const page = await newContextPage(browser);
  await asAdmin(page);
  const me = await (await page.request.get('/api/auth/me')).json();
  await page.request.put('/api/admin/settings', {
    data: { registrationMode: 'open' },
    headers: { origin: 'http://localhost:5173', 'x-csrf-token': me.csrfToken },
  });
});

test('admin: closed sign-up, add a teacher with a password link, lock them', async ({ page, browser }) => {
  test.setTimeout(90_000); // several browsers and sign-ups in one test
  await asAdmin(page);
  await page.getByRole('button', { name: /Account menu/ }).click();
  await page.getByRole('menuitem', { name: 'Administration' }).click();
  await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Invitations' })).toHaveCount(0);

  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: /Closed/ }).click();
  await expect(page.getByRole('radio', { name: /Closed/ })).toHaveAttribute('aria-checked', 'true');

  const stranger = await newContextPage(browser);
  await stranger.goto('/register');
  await expect(stranger.getByRole('heading', { name: 'Sign-up is closed' })).toBeVisible();

  // The administrator adds the account; the teacher chooses a password through the link.
  await page.getByRole('tab', { name: 'People' }).click();
  await page.getByRole('button', { name: 'Add a teacher' }).click();
  const email = mail();
  await page.getByLabel('Name', { exact: true }).fill('Added Teacher');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Create account' }).click();
  const url = await page.getByLabel('Set-password link').inputValue();
  await page.getByRole('button', { name: 'Done' }).click();

  const guest = await newContextPage(browser);
  await guest.goto(url);
  await guest.getByLabel('New password').fill('e2e-password-123');
  await guest.getByLabel('Repeat the password').fill('e2e-password-123');
  await guest.getByRole('button', { name: 'Save password and sign in' }).click();
  await expect(guest.getByRole('heading', { name: 'My Library' })).toBeVisible();

  // Lock them: they are signed out immediately.
  await page.getByRole('button', { name: 'Actions for Added Teacher' }).click();
  await page.getByRole('menuitem', { name: 'Lock account' }).click();
  await expect(page.getByText('Locked')).toBeVisible();
  await guest.reload();
  await expect(guest).toHaveURL(/\/login/);

  // Reopen sign-up for the other tests.
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: /Anyone with the address/ }).click();
  await expect(page.getByRole('radio', { name: /Anyone with the address/ })).toHaveAttribute('aria-checked', 'true');
});

test('profile: change name and password', async ({ page }) => {
  const email = await signUp(page, 'Profile Teacher');
  await page.goto('/profile');
  await page.getByLabel('Display name').fill('Renamed Teacher');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.getByLabel('Current password').fill('e2e-password-123');
  await page.getByLabel('New password', { exact: true }).fill('another-password-456');
  await page.getByLabel('Repeat the new password').fill('another-password-456');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed.')).toBeVisible();

  await page.getByRole('button', { name: /Account menu/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('another-password-456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'My Library' })).toBeVisible();
});

test('accessibility: no serious or critical axe violations on the main pages', async ({ page }) => {
  test.setTimeout(180_000);
  await signUp(page, 'A11y Teacher');
  const pages = ['/', '/new', '/plans', '/profile', '/trash'];
  const lessonLink = await page.getByRole('link', { name: /^Open / }).first().getAttribute('href');
  pages.push(lessonLink!);
  const problems: string[] = [];
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => localStorage.setItem('cd.theme', t), theme);
    for (const p of pages) {
      await page.goto(p);
      await expect(page.locator('main')).toBeVisible();
      await page.waitForTimeout(600);
      const r = await new AxeBuilder({ page }).exclude('iframe').analyze();
      for (const v of r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')) {
        problems.push(`[${theme}] ${p}: ${v.id} — ${v.nodes.map((nd) => nd.target.join(' ')).slice(0, 3).join(' | ')}`);
      }
    }
  }
  await page.goto('/login');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('accessibility: sign-in pages and administration', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  const scan = async (p: Page, label: string) => {
    await p.waitForTimeout(600);
    const r = await new AxeBuilder({ page: p }).exclude('iframe').analyze();
    for (const v of r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')) {
      problems.push(`${label}: ${v.id} — ${v.nodes.map((nd) => nd.target.join(' ')).slice(0, 3).join(' | ')}`);
    }
  };
  const anon = await newContextPage(browser);
  for (const path of ['/login', '/register', '/forgot']) {
    await anon.goto(path);
    await expect(anon.locator('h1')).toBeVisible();
    await scan(anon, path);
  }
  await asAdmin(page);
  for (const tab of ['', 'people', 'settings', 'activity']) {
    await page.goto(`/admin${tab ? `?tab=${tab}` : ''}`);
    await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible();
    await scan(page, `/admin ${tab || 'overview'}`);
  }
  expect(problems, problems.join('\n')).toEqual([]);
});
