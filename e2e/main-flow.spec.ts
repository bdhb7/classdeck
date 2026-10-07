import { expect, test, type Page } from '@playwright/test';

const PASSWORD = 'e2e-password-123';
let n = 0;

async function signUp(page: Page) {
  const email = `teacher${Date.now()}${n++}@school.test`;
  await page.goto('/register');
  await page.getByLabel('Your name').fill('E2E Teacher');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'My Library' })).toBeVisible();
  return email;
}

const LESSON = `<!DOCTYPE html><html><head><title>Colours Game</title>
<style>body{margin:0;display:grid;place-items:center;height:100vh;font:48px sans-serif}</style></head>
<body><div id="out">Press → to start</div>
<script>
  let count = 0;
  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { count++; document.getElementById('out').textContent = 'Slide ' + count; e.preventDefault(); }
  });
  localStorage.setItem('score', '5'); // must not crash inside the sandbox
</script></body></html>`;

test('paste → save → present → keys reach the lesson → Esc exits', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signUp(page);
  // Sample lessons are seeded for every new account.
  await expect(page.getByText('Sample: Past Simple Quiz').first()).toBeVisible();

  await page.getByRole('link', { name: 'New lesson' }).click();
  await page.evaluate((html) => navigator.clipboard.writeText(html), LESSON);
  await page.getByRole('button', { name: 'Paste from clipboard' }).click();
  await expect(page.getByPlaceholder('Lesson title')).toHaveValue('Colours Game');

  // Live preview renders inside the sandboxed iframe on the content origin.
  const preview = page.frameLocator('iframe[title="Lesson preview"]');
  await expect(preview.getByText('Press → to start')).toBeVisible();

  await page.getByRole('button', { name: 'Save lesson' }).click();
  await expect(page.getByRole('heading', { name: 'Colours Game' })).toBeVisible();

  await page.getByRole('button', { name: 'Present' }).click();
  await expect(page).toHaveURL(/\/present\//);
  const frame = page.frameLocator('iframe[title="Colours Game"]');
  await expect(frame.getByText('Press → to start')).toBeVisible();
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(frame.getByText('Slide 2')).toBeVisible();
  expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);

  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/lessons\/[0-9A-Z]{26}$/);
});

test('lesson JavaScript cannot read the session or call the API', async ({ page, baseURL }) => {
  await signUp(page);
  const attack = `<!DOCTYPE html><html><head><title>Attack</title></head><body><pre id="r">running</pre><script>
    const r = {};
    try { r.cookie = document.cookie; } catch (e) { r.cookie = 'blocked'; }
    try { r.parentCookie = parent.document.cookie; } catch (e) { r.parentCookie = 'blocked'; }
    try { r.topUrl = top.location.href; } catch (e) { r.topUrl = 'blocked'; }
    fetch('${baseURL}/api/lessons', { credentials: 'include' })
      .then((res) => res.text()).then((t) => { r.api = 'LEAK ' + t.slice(0, 40); })
      .catch(() => { r.api = 'blocked'; })
      .finally(() => { document.getElementById('r').textContent = JSON.stringify(r); });
  </script></body></html>`;
  const res = await page.evaluate(async (html) => {
    const me = await (await fetch('/api/auth/me')).json();
    const r = await fetch('/api/lessons', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': me.csrfToken }, body: JSON.stringify({ html }) });
    return r.json();
  }, attack);
  await page.goto(`/lessons/${res.id}`);
  const out = page.frameLocator('iframe[title="Attack"]').locator('#r');
  await expect(out).not.toHaveText('running');
  const result = JSON.parse((await out.textContent()) ?? '{}');
  expect(result).toEqual({ cookie: 'blocked', parentCookie: 'blocked', topUrl: 'blocked', api: 'blocked' });
});

test('another teacher cannot open my lesson', async ({ page, browser }) => {
  await signUp(page);
  await page.getByText('Sample: Animal Flashcards').first().click();
  const url = page.url();

  const other = await browser.newPage();
  await signUp(other);
  await other.goto(url);
  await expect(other.getByText('Lesson not found.')).toBeVisible();
  await other.close();
});
