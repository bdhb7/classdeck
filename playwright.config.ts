import { defineConfig, devices } from '@playwright/test';

// E2E runs against the dev servers with a throwaway data directory.
const DATA = 'test-results/e2e-data';

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: `rm -rf ${DATA} && cd server && DATA_DIR=../${DATA} LOG_LEVEL=warn npx tsx src/main.ts`,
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
