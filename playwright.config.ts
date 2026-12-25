import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  timeout: process.env.ATLAS_TEST_URL ? 120_000 : 45_000,
  use: {
    baseURL: process.env.ATLAS_TEST_URL || 'http://127.0.0.1:8787',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.ATLAS_TEST_URL
    ? undefined
    : {
        command: 'npm run dev',
        url: 'http://127.0.0.1:8787/api/shops',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
