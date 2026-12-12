/** Exercise native Vue rendering, persisted edits and responsive navigation with fictional data. */
import fs from 'node:fs'
import { test, expect } from '@playwright/test'

const fixture = JSON.parse(fs.readFileSync(process.env.VANSOR_BROWSER_FIXTURE, 'utf8'))
const app = '/index.php/apps/vansor_relations/'

/** Authenticate normally; keep all browser network requests on the disposable loopback server. */
async function login(page, context) {
  await context.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:8765' ? route.continue() : route.abort())
  await page.goto('/index.php/login')
  await page.locator('input[name="user"]').fill(fixture.username)
  await page.locator('input[name="password"]').fill(fixture.password)
  const form = page.locator('form').filter({ has: page.locator('input[name="password"]') })
  await Promise.all([
    page.waitForURL(url => !url.pathname.endsWith('/login')),
    form.locator('button[type="submit"], input[type="submit"]').first().click(),
  ])
  await page.goto(app)
  await expect(page.locator('.app-loading')).toHaveCount(0)
  await expect(page.locator('.app-error')).toHaveCount(0)
  await expect(page.locator('.vansor-root.native')).toBeVisible()
  await expect(page.locator('.relations-navigation-top')).toContainText(fixture.workspaceName)
}

/** Select a visible native navigation link and close the mobile drawer when needed. */
async function navigate(page, hash, mobile = false) {
  if (mobile) {
    const open = page.getByRole('button', { name: 'Open navigation', exact: true })
    if (await open.isVisible()) await open.click()
  }
  await page.locator(`.relations-navigation a[href="#${hash}"]`).click()
  if (mobile) {
    const close = page.getByRole('button', { name: 'Close navigation', exact: true })
    if (await close.isVisible()) await close.click()
  }
  await expect(page).toHaveURL(new RegExp(`#${hash}$`))
}

/** Await the actual native revision write before checking its rendered state. */
async function changeSelect(page, locator, value, recordId) {
  const persisted = page.waitForResponse(response => response.request().method() === 'PUT'
    && new URL(response.url()).pathname.endsWith(`/records/${recordId}`))
  await locator.selectOption(value)
  expect((await persisted).status()).toBe(200)
  await expect(locator).toHaveValue(value)
}

test('desktop-native-workflow', async ({ page, context }) => {
  const scriptErrors = []
  page.on('pageerror', error => scriptErrors.push(error.name))
  await login(page, context)
  for (const hash of ['overview', 'map', 'address-book', 'funding-overview', 'products', 'nextcloud-work']) {
    await expect(page.locator(`.relations-navigation a[href="#${hash}"]`)).toBeVisible()
  }
  await navigate(page, 'funding-overview')
  await expect(page.locator('.relations-toolbar h1')).toHaveText('Funding and Opportunities')
  expect(await page.locator('.relations-toolbar h1').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await page.getByRole('navigation', { name: 'Funding views' }).getByRole('button', { name: 'Opportunities', exact: true }).click()
  await page.getByRole('button', { name: 'Open full page for Fictional browser funding', exact: true }).click()
  const full = page.getByRole('article', { name: 'Fictional browser funding', exact: true })
  await expect(full).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`#funding-opportunities/${fixture.fundingId}/page$`))
  await full.getByRole('navigation', { name: 'Record sections' }).getByRole('button', { name: 'Documents', exact: true }).click()
  const preparation = full.getByLabel('Preparation state for Fictional proposal', { exact: true })
  await expect(preparation).toHaveValue('untouched')
  for (const [value, color] of [['underway', 'yellow'], ['blocked', 'red'], ['untouched', 'white'], ['done', 'green']]) {
    await changeSelect(page, preparation, value, fixture.fundingId)
    await expect(preparation.locator('xpath=ancestor::label')).toHaveClass(new RegExp(`workflow-${color}`))
  }
  await navigate(page, 'map')
  await expect(page.locator('.map-surface')).toBeVisible()
  await page.getByRole('button', { name: 'Browse records', exact: true }).click()
  // The map marker's accessible name includes the symbol and colour before the record.
  await page.getByRole('complementary', { name: 'Matching map records' })
    .getByRole('button', { name: /(?:^| )Fictional browser funding$/ }).click()
  await expect(page.locator('.relations-record-sidebar')).toBeVisible()
  await expect(page.locator('.full-record-page')).toHaveCount(0)
  const expand = page.getByRole('button', { name: 'Open full page', exact: true })
  await expect(expand).toBeVisible()
  expect(await expand.evaluate(el => Array.from(el.querySelectorAll('span')).every(s => s.clientWidth === 0 || s.scrollWidth <= s.clientWidth + 1))).toBe(true)
  await expand.click()
  await expect(full).toBeVisible()
  await full.getByRole('button', { name: 'Back to list / map', exact: true }).click()
  await expect(page).toHaveURL(/#map$/)
  await expect(page.locator('.map-surface')).toBeVisible()
  await navigate(page, 'products')
  await page.getByRole('navigation', { name: 'Product views' }).getByRole('button', { name: 'Roadmap', exact: true }).click()
  const plan = page.getByRole('button', { name: 'Plan Fictional browser product stage and dates', exact: true })
  await plan.click()
  await expect(plan).toHaveAttribute('aria-expanded', 'true')
  const stage = page.getByLabel('Stage for Fictional browser product', { exact: true })
  await changeSelect(page, stage, 'planned', fixture.productId)
  await page.reload()
  await page.getByRole('navigation', { name: 'Product views' }).getByRole('button', { name: 'Roadmap', exact: true }).click()
  await plan.click()
  await expect(stage).toHaveValue('planned')
  // The clean acceptance server has DAV and no Deck. Never send a request to a missing app.
  const deckRequests = []
  page.on('request', request => { if (new URL(request.url()).pathname.includes('/apps/deck/')) deckRequests.push(request.url()) })
  await navigate(page, 'nextcloud-work')
  await expect(page.getByRole('region', { name: 'Task assignments' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Calendar events', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Deck boards', exact: true })).toHaveCount(0)
  expect(deckRequests).toEqual([])
  expect(scriptErrors).toEqual([])
})

test('mobile-native-navigation', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page, context)
  await navigate(page, 'funding-overview', true)
  await page.getByRole('navigation', { name: 'Funding views' }).getByRole('button', { name: 'Opportunities', exact: true }).click()
  await page.getByRole('button', { name: 'Open full page for Fictional browser funding', exact: true }).click()
  const full = page.getByRole('article', { name: 'Fictional browser funding', exact: true })
  await expect(full).toBeVisible()
  const sections = full.getByRole('navigation', { name: 'Record sections' })
  await expect(sections.getByRole('button', { name: 'Connections' })).toBeInViewport()
  expect(await sections.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  const bounds = await full.boundingBox()
  expect(bounds.x).toBeGreaterThanOrEqual(-1)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(391)
  await full.getByRole('button', { name: 'Back to list / map', exact: true }).click()
  await navigate(page, 'products', true)
  await expect(page.getByRole('heading', { name: 'Products & ideas', exact: true, level: 2 })).toBeVisible()
  await page.getByRole('navigation', { name: 'Product views' }).getByRole('button', { name: 'Roadmap', exact: true }).click()
  await page.getByRole('button', { name: 'Plan Fictional browser product stage and dates', exact: true }).click()
  await expect(page.getByLabel('Stage for Fictional browser product', { exact: true })).toBeVisible()
  expect(await page.locator('.relations-content').evaluate(element => element.scrollWidth <= element.clientWidth + 2)).toBe(true)
})
