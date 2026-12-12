import { expect, test } from '@playwright/test'
import { VERSION } from '../../shared/constants.js'

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 700 }]) {
  test(`review heading remains accessible and clears the menu at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    const title = page.locator('.relations-toolbar h1')
    await expect(title).toHaveText('Overview')
    expect(await page.evaluate(() => window.VANSOR_CONFIG.version)).toBe(VERSION)
    const heading = page.getByRole('heading', { level: 1, name: 'Overview', exact: true })
    await expect(heading).toHaveCount(1)
    await expect(heading).toHaveCSS('position', 'absolute')
    await expect(heading).toHaveCSS('clip-path', 'inset(50%)')
    const button = await page.locator('.app-navigation-toggle').boundingBox()
    const visibleTitle = await title.boundingBox()
    expect(visibleTitle.x).toBeGreaterThanOrEqual(button.x + button.width)
    expect(visibleTitle.y).toBeLessThan(button.y + button.height)
  })
}

test('phone map exposes stacked results, legend and filters, then survives navigation during resize', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 390, height: 700 })
  await page.goto('/#map')
  await page.getByRole('button', { name: 'Browse records' }).click()
  const results = page.locator('.map-results')
  await expect(results).toBeInViewport({ ratio: 0.99 })
  const legend = page.locator('.map-legend')
  const box = await results.boundingBox()
  expect((await legend.boundingBox()).y).toBeGreaterThanOrEqual(box.y + box.height)
  await expect(page.locator('.primary-view')).toHaveCSS('overflow-y', 'auto')
  await page.getByRole('button', { name: 'Close map results' }).click()
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  await expect(page.locator('#map-filter-panel')).toBeInViewport({ ratio: 0.99 })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.evaluate(() => { location.hash = '#funding-overview' })
  await expect(page.locator('.relations-toolbar h1')).toHaveText('Funding and Opportunities')
  // Allow Leaflet's former 200 ms delayed moveend callback to surface as a page error.
  await page.waitForTimeout(250)
  expect(errors).toEqual([])
})

test('mobile section selection closes the menu and does not carry scroll between lists', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 })
  await page.goto('/#address-book')
  const primary = page.locator('.primary-view')
  await expect(primary).toBeVisible()
  await primary.evaluate(element => { element.scrollTop = 700 })
  expect(await primary.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Open navigation', exact: true }).click()
  await page.locator('.relations-navigation a[href="#overview"]').click()
  await expect(page.locator('.relations-toolbar h1')).toHaveText('Overview')
  await expect(page.locator('.app-navigation-toggle')).toHaveAttribute('aria-expanded', 'false')
  expect(await primary.evaluate(element => element.scrollTop)).toBe(0)
})

test('the review links return matching file types and missing packages never return HTML', async ({ request }) => {
  const { readiness } = await (await request.get('/api/v1/bootstrap')).json()
  expect(readiness.verificationUrl).toBe('/docs/VERIFICATION.md')
  const report = await request.get(readiness.verificationUrl)
  expect(report.status()).toBe(200)
  expect(report.headers()['content-type']).toContain('text/plain')
  expect(await report.text()).toMatch(/^#/m)
  for (const [key, name] of [
    ['packageUrl', `vansor_relations-${VERSION}-unsigned.tar.gz`],
    ['sourceUrl', `vansor-relations-source-${VERSION}.tar.gz`],
  ]) {
    const href = '/downloads/' + name
    const file = await request.head(href)
    if (!readiness[key]) {
      expect(file.status()).toBe(404)
      continue
    }
    expect(readiness[key]).toBe(href)
    expect(file.status()).toBe(200)
    expect(file.headers()['content-type']).toBe('application/gzip')
    expect(file.headers()['content-disposition']).toContain(name)
  }
  expect((await request.get('/downloads/missing-archive.tar.gz')).status()).toBe(404)
})

test('long product assessments keep navigation actions in view on desktop and mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#products')
  await page.getByRole('button', { name: 'Add product or idea', exact: true }).first().click()
  const wizard = page.locator('.priority-wizard')
  await wizard.locator('[data-product-field="name"] input').fill('Example product')
  const next = wizard.getByRole('button', { name: 'Continue', exact: true })
  await expect(next).toBeInViewport({ ratio: 0.99 })
  await page.setViewportSize({ width: 390, height: 700 })
  for (let step = 1; step <= 3; step++) {
    await expect(next).toBeInViewport({ ratio: 0.99 })
    await next.click()
  }
  await expect(wizard.getByRole('button', { name: 'Save product or idea' })).toBeInViewport({ ratio: 0.99 })
})

test('workspace headings and search fit together across screen sizes', async ({ page }) => {
  await page.goto('/#overview')
  for (const width of [1450, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 840 })
    for (const route of ['overview', 'map', 'products', 'funding-opportunities', 'stakeholder-overview']) {
      await page.goto('/#' + route)
      const bar = page.locator('.relations-toolbar')
      await expect(bar.locator('input[type="search"]')).toBeVisible()
      await expect.poll(() => bar.evaluate(element => {
        const title = element.querySelector('h1')
        const input = element.querySelector('input')
        const titleBounds = title.getBoundingClientRect()
        const searchBounds = input.getBoundingClientRect()
        return title.scrollWidth <= title.clientWidth + 1 && searchBounds.right <= innerWidth + 1
          && (titleBounds.right <= searchBounds.left || titleBounds.bottom <= searchBounds.top)
      })).toBe(true)
    }
  }
})
