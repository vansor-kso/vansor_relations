/** Real native acceptance with private runner output and fictional failure screenshots. */
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: 'native.spec.mjs',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 90_000,
  globalTimeout: 240_000,
  expect: { timeout: 15_000 },
  forbidOnly: true,
  outputDir: process.env.VANSOR_BROWSER_OUTPUT,
  reporter: [['json', { outputFile: process.env.VANSOR_BROWSER_RESULTS }]],
  use: {
    browserName: 'chromium',
    headless: true,
    baseURL: 'http://127.0.0.1:8765',
    viewport: { width: 1440, height: 1000 },
    locale: 'en-GB',
    timezoneId: 'Europe/Stockholm',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: 'only-on-failure',
    trace: 'off',
    video: 'off',
  },
})
