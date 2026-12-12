/** One ordinary framework launch; no alternate executables or sandbox flags. */
import { chromium } from '@playwright/test'
let browser
try {
  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage()
  await page.setContent('<title>Fictional browser acceptance probe</title>')
  if (await page.title() !== 'Fictional browser acceptance probe') throw new Error('Probe did not execute')
  process.stdout.write(JSON.stringify({ status: 'passed', browserVersion: browser.version() }) + '\n')
} catch {
  process.stdout.write(JSON.stringify({ status: 'blocked', reason: 'Standard Chromium launch is unavailable in this environment.' }) + '\n')
  process.exitCode = 1
} finally {
  await browser?.close()
}
