import { existsSync } from 'node:fs';
import { chromium, defineConfig, devices } from '@playwright/test';

const baseURL = (process.env.E2E_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const envChannel = process.env.E2E_BROWSER_CHANNEL as 'chrome' | undefined;
const resolvedChannel =
  envChannel || (existsSync(chromium.executablePath()) ? undefined : ('chrome' as const));

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/full-lifecycle-financial.spec.ts'],
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 180_000,
  expect: {
    timeout: 15_000,
  },
  reporter: process.env.CI ? 'github' : [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/fullstack-journey' }]],
  outputDir: 'test-results/fullstack-journey',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(resolvedChannel ? { channel: resolvedChannel } : {}),
      },
    },
  ],
});
