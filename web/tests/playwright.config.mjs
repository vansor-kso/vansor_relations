/** Run standalone review checks with npx playwright test --config web/tests/playwright.config.mjs. */
import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4579'
export default defineConfig({
  testMatch: 'review-shell.spec.mjs',
  workers: 1,
  outputDir: '../../artifacts/review-browser',
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: { executablePath: process.env.VANSOR_CHROMIUM },
    reducedMotion: 'reduce',
  },
  webServer: {
    command: 'node scripts/dev.mjs --host 127.0.0.1 --port 4579',
    cwd: '../..',
    url: baseURL,
  },
})
