import { request } from '@playwright/test';

export const E2E_ADMIN = { email: 'e2e-admin@school.test', password: 'e2e-password-123', name: 'E2E Admin' };

/** The E2E server starts with an empty database: the first account registered becomes the administrator. */
export default async function globalSetup() {
  const ctx = await request.newContext({ baseURL: 'http://localhost:5173', extraHTTPHeaders: { origin: 'http://localhost:5173' } });
  const res = await ctx.post('/api/auth/register', { data: E2E_ADMIN });
  if (res.status() !== 200) throw new Error(`Could not create the E2E admin: ${res.status()} ${await res.text()}`);
  await ctx.dispose();
}
