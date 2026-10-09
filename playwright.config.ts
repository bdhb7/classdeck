import { defineConfig, devices } from '@playwright/test';

// E2E runs against the dev servers with a throwaway data directory.
const DATA = 'test-results/e2e-data';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // Lesson iframes load from a second server; on a busy machine 5 s is too tight.
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: 'http://localhost:5173',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      // Server log goes to test-results/server.log (useful when a test fails).
      command: `rm -rf ${DATA} && mkdir -p ${DATA} && cd server && DATA_DIR=../${DATA} LOG_LEVEL=info EMAIL_VERIFICATION=false MAIL_CAPTURE_FILE=../${DATA}/mail.jsonl npx tsx src/main.ts > ../test-results/server.log 2>&1`,
      url: 'http://127.0.0.1:3000/api/healthz',
      reuseExistingServer: false,
    },
    {
      command: 'npm -w web run dev',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
    },
  ],
});
